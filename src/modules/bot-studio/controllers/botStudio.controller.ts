import { Request, Response } from 'express';
import prisma from '../../../config/database';
import { aiService } from '../../../ai/aiService';
import { ragService } from '../../rag/services/rag.service';
const { PDFParse } = require('pdf-parse');

export class BotStudioController {
    /**
     * Get Persona and Global Bot Settings
     */
    async getSettings(req: Request, res: Response) {
        const tenantId = (req as any).user.tenantId;
        try {
            const settings = await aiService.getAISettings(tenantId);
            return res.json({ success: true, data: settings });
        } catch (error) {
            return res.status(500).json({ success: false, message: (error as Error).message });
        }
    }

    /**
     * Update Persona (Tone, Name, Prompt)
     */
    async updateSettings(req: Request, res: Response) {
        const tenantId = (req as any).user.tenantId;
        const body = req.body;
        try {
            await aiService.updateAISettings(tenantId, body);
            return res.json({ success: true, message: 'Settings updated successfully' });
        } catch (error) {
            return res.status(500).json({ success: false, message: (error as Error).message });
        }
    }

    /**
     * Get all Knowledge Sources (URLs and Files)
     */
    async getKnowledgeSources(req: Request, res: Response) {
        const tenantId = (req as any).user.tenantId;
        try {
            const sources = await (prisma as any).ragSource.findMany({
                where: { tenantId },
                orderBy: { createdAt: 'desc' },
                select: { id: true, title: true, url: true, type: true, status: true, totalChunks: true, createdAt: true }
            });
            return res.json({ success: true, data: sources });
        } catch (error) {
            return res.status(500).json({ success: false, message: (error as Error).message });
        }
    }

    /**
     * Upload a document or manual knowledge text
     */
    async uploadKnowledge(req: Request, res: Response) {
        const tenantId = (req as any).user.tenantId;
        const file = (req as any).file;
        const { title, content, fileName, text, file: bodyFile } = req.body;
        
        // Resolve Content: priority to explicit text fields, then the 'file' field in body, then Multer buffer
        let activeContent = content || text || bodyFile;

        // Diagnostic Logging
        const hasEffectiveContent = !!(activeContent || file?.buffer);
        console.log(`[BotStudio] 📂 Upload Recieved:`, { 
            hasMulterFile: !!file,
            bodyFields: Object.keys(req.body),
            contentType: typeof activeContent
        });

        if (activeContent) {
            const preview = typeof activeContent === 'string' 
                ? activeContent.substring(0, 100).replace(/\n/g, ' ') 
                : `OBJECT [Keys: ${Object.keys(activeContent)}]`;
            console.log(`[BotStudio] Content Received: ${preview}`);
            
            // Re-validate if it's an empty object {} which happens if FE tries to JSON.stringify a File object
            if (typeof activeContent === 'object' && Object.keys(activeContent as any).length === 0) {
                console.warn(`[BotStudio] ⚠️ Warning: "file" received as empty object. Frontend may be failing to stringify file data.`);
                activeContent = null; // Force fallback or failure
            }
        }

        // Resolve Title: priority to body, then file name
        const activeTitle = title || fileName || file?.originalname || 'Uploaded Document';
        
        // NEW: Advanced Normalization and PDF Signature Detection
        if (activeContent) {
            try {
                let bufferToParse: Buffer | null = null;

                // Case 1: Object Payload (Try to dig for data)
                if (typeof activeContent === 'object' && activeContent !== null) {
                    const obj = activeContent as any;
                    activeContent = obj.data || obj.content || obj.text || obj.base64 || obj.uri || obj.file || obj.raw;
                    // If still an object, it's garbage
                    if (activeContent && typeof activeContent === 'object') activeContent = null;
                }

                // Case 2: Base64 String with 'data:' prefix
                if (typeof activeContent === 'string' && activeContent.startsWith('data:')) {
                    const parts = activeContent.split(',');
                    if (parts.length > 1) {
                        bufferToParse = Buffer.from(parts[1], 'base64');
                    }
                } 
                // Case 3: Raw Base64 String 
                else if (typeof activeContent === 'string' && (activeContent.startsWith('JVBERi') || activeContent.length > 50000)) {
                    const potentialBuffer = Buffer.from(activeContent, 'base64');
                    if (potentialBuffer.slice(0, 4).toString('utf-8') === '%PDF') {
                        bufferToParse = potentialBuffer;
                    }
                }
                // Case 4: Raw Binary string starting with %PDF
                else if (typeof activeContent === 'string' && activeContent.startsWith('%PDF')) {
                    bufferToParse = Buffer.from(activeContent, 'utf-8');
                }

                if (bufferToParse) {
                    const parser = new PDFParse({ data: bufferToParse });
                    const result = await parser.getText();
                    activeContent = result.text;
                    await parser.destroy();
                    console.log(`[BotStudio] 📄 PDF Signature Extracted: ${activeContent?.length || 0} chars`);
                }
            } catch (err: any) {
                console.error(`[BotStudio] ⚠️ Normalization/parse failed:`, err.message);
            }
        }

        // Case 5: Standard Multi-part File Upload (Multer) fallback
        if ((!activeContent || activeContent.length < 50) && file?.buffer) {
            try {
                if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
                    console.log(`[BotStudio] 📄 Parsing Multer PDF...`);
                    const parser = new PDFParse({ data: file.buffer });
                    const result = await parser.getText();
                    activeContent = result.text;
                    await parser.destroy();
                    console.log(`[BotStudio] 📄 Multer PDF Parsed: ${activeContent?.length || 0} chars`);
                } else {
                    activeContent = file.buffer.toString('utf-8');
                }
            } catch (error: any) {
                console.error(`[BotStudio] ❌ Multer Processing Error:`, error);
            }
        }

        const stringContent = typeof activeContent === 'string' ? activeContent : String(activeContent || '');

        if (!activeTitle || !stringContent || stringContent.trim().length < 5) {
            console.error(`[BotStudio] 🛑 Extraction Failed: Title: ${activeTitle}, ContentLen: ${stringContent.length}`);
            return res.status(400).json({ 
                success: false, 
                message: 'Request contains no readable content. If sending a file via JSON, use a Base64 string. If using Multipart, ensure the field is named "file".',
                received: { title: !!activeTitle, contentLen: stringContent.length, isMultipart: !!file }
            });
        }

        try {
            const source = await (prisma as any).ragSource.create({
                data: {
                    tenantId,
                    title: activeTitle,
                    type: 'FILE',
                    status: 'queued'
                }
            });

            ragService.ingestTextContent(tenantId, activeTitle, stringContent, source.id)
                .catch(err => console.error(`[BotStudio] Ingestion failed: ${err.message}`));

            return res.json({ success: true, message: 'Knowledge index started', data: { id: source.id, status: 'processing' } });
        } catch (error) {
            return res.status(500).json({ success: false, message: (error as Error).message });
        }
    }

    /**
     * Delete Knowledge
     */
    async deleteKnowledge(req: Request, res: Response) {
        const tenantId = (req as any).user.tenantId;
        const { id } = req.params;
        try {
            await (prisma as any).ragSource.delete({
                where: { id, tenantId }
            });
            return res.json({ success: true, message: 'Source deleted' });
        } catch (error) {
            return res.status(500).json({ success: false, message: (error as Error).message });
        }
    }
}

export const botStudioController = new BotStudioController();
