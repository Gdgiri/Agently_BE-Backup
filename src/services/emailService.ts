
import nodemailer from 'nodemailer';
import imaps from 'imap-simple';
import { simpleParser } from 'mailparser';
import { marked } from 'marked';
import prisma from '../config/database';
import { eventBus, SystemEvents } from '../events/eventBus';

export class EmailService {
    private async getTransporter(tenantId: string) {
        const tenant = await (prisma.tenant as any).findUnique({
            where: { id: tenantId },
            select: {
                emailSmtpHost: true,
                emailSmtpPort: true,
                emailUser: true,
                emailPassword: true,
                emailAddress: true
            }
        });

        if (!tenant?.emailSmtpHost || !tenant?.emailUser || !tenant?.emailPassword) {
            throw new Error('Email SMTP credentials not configured for tenant');
        }

        return nodemailer.createTransport({
            host: tenant.emailSmtpHost,
            port: tenant.emailSmtpPort || 587,
            secure: tenant.emailSmtpPort === 465,
            auth: {
                user: tenant.emailUser,
                pass: tenant.emailPassword
            },
            tls: {
                rejectUnauthorized: false
            }
        });
    }

    async sendEmail(tenantId: string, to: string, subject: string, body: string, options: { replyToId?: string; inReplyTo?: string; references?: string; useTemplate?: boolean } = {}) {
        try {
            const transporter = await this.getTransporter(tenantId);
            const tenant = await (prisma.tenant as any).findUnique({ where: { id: tenantId }, select: { emailAddress: true, name: true } });

            const mailOptions: any = {
                from: tenant?.emailAddress || undefined,
                to,
                subject,
                text: body,
                html: options.useTemplate !== false ? await this.wrapInTemplate(body, tenant?.name || 'Agently Support') : body.replace(/\n/g, '<br>'),
            };

            if (options.inReplyTo) {
                mailOptions.inReplyTo = options.inReplyTo;
                mailOptions.references = options.references ? `${options.references} ${options.inReplyTo}` : options.inReplyTo;
            }

            const info = await transporter.sendMail(mailOptions);
            return { success: true, messageId: info.messageId };
        } catch (error: any) {
            console.error('[EmailService] Send error:', error.message);
            return { success: false, error: error.message };
        }
    }

    async fetchNewEmails(tenantId: string) {
        const tenant = await (prisma.tenant as any).findUnique({
            where: { id: tenantId },
            select: {
                emailImapHost: true,
                emailImapPort: true,
                emailUser: true,
                emailPassword: true
            }
        });

        if (!tenant?.emailImapHost || !tenant?.emailUser || !tenant?.emailPassword) {
            return;
        }

        const config = {
            imap: {
                user: tenant.emailUser,
                password: tenant.emailPassword,
                host: tenant.emailImapHost,
                port: tenant.emailImapPort || 993,
                tls: true,
                tlsOptions: {
                    rejectUnauthorized: false
                },
                authTimeout: 3000
            }
        };

        try {
            const connection = await imaps.connect(config);
            await connection.openBox('INBOX');

            const searchCriteria = ['UNSEEN'];
            const fetchOptions = {
                bodies: ['HEADER', 'TEXT', ''],
                markSeen: true
            };

            const messages = await connection.search(searchCriteria, fetchOptions);

            for (const item of messages) {
                const all = item.parts.find(p => p.which === '');
                if (!all) continue;

                const id = item.attributes.uid;
                const parsed = await simpleParser(all.body);

                const senderEmail = parsed.from?.value[0]?.address;
                const senderName = parsed.from?.value[0]?.name || senderEmail || 'Unknown';
                const subject = parsed.subject || '';
                const body = parsed.text || '';
                const messageId = parsed.messageId || `email-${Date.now()}`;
                const references = parsed.references;

                if (!senderEmail) continue;

                // Delegate to ChatService to save message, upsert contact, and emit final event
                const { chatService } = await import('./chatService');
                await chatService.handleInboundEmail(tenantId, senderEmail!, senderName, subject, body, messageId!, {
                    inReplyTo: parsed.inReplyTo,
                    references: Array.isArray(references) ? references.join(' ') : references,
                    timestamp: parsed.date
                });
            }
            connection.end();
        } catch (error: any) {
            console.error(`[EmailService] IMAP error for tenant ${tenantId}:`, error.message);
        }
    }
    private async wrapInTemplate(content: string, companyName: string) {
        // Parse markdown to HTML
        const htmlContent = await marked.parse(content);

        return `
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
        body { margin: 0; padding: 0; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f9fafb; color: #111827; }
        .container { max-width: 600px; margin: 40px auto; background: #ffffff; border-radius: 24px; overflow: hidden; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05); }
        .header { background: linear-gradient(135deg, #10b981 0%, #059669 100%); padding: 40px; text-align: center; }
        .header h1 { color: #ffffff; margin: 0; font-size: 24px; font-weight: 900; letter-spacing: -0.025em; }
        .content { padding: 48px; line-height: 1.6; font-size: 16px; font-weight: 500; }
        .footer { background-color: #fdfdfd; padding: 32px; text-align: center; border-top: 1px solid #f3f4f6; }
        .footer p { margin: 0; color: #9ca3af; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; }
        .btn { display: inline-block; padding: 12px 24px; background-color: #10b981; color: #ffffff; text-decoration: none; border-radius: 12px; font-weight: 700; margin-top: 24px; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>${companyName}</h1>
        </div>
        <div class="content">
            ${htmlContent}
        </div>
        <div class="footer">
            <p>&copy; ${new Date().getFullYear()} ${companyName}. Powerd by Agently.</p>
        </div>
    </div>
</body>
</html>
        `.trim();
    }
}

export const emailService = new EmailService();
