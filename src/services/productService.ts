
import { PrismaClient } from '@prisma/client';
import { MetaService } from '../integrations/MetaService';
import prisma from '../config/database';

export class ProductService {
    async getAll(tenantId: string) {
        return prisma.product.findMany({
            where: { tenantId },
            include: { categoryRef: true },
            orderBy: { createdAt: 'desc' }
        });
    }

    async getById(id: string, tenantId: string) {
        return prisma.product.findFirst({
            where: { id, tenantId },
            include: { categoryRef: true }
        });
    }

    async create(tenantId: string, data: any) {
        console.log(`[ProductCreate] Creating local product for Tenant: ${tenantId}`);

        // 1. Image Validation
        if (data.imageUrl && !data.imageUrl.startsWith('https://')) {
            throw new Error('Meta requires public HTTPS image URL');
        }

        // 2. Extract metadata (fields that aren't top-level model properties)
        const { title, description, price, currency, category, imageUrl, status, availability, brand, condition, link, salePrice, type, categoryId, ...metadata } = data;

        // 3. Save product locally first
        const product = await prisma.product.create({
            data: {
                title,
                description,
                price,
                currency,
                category,
                imageUrl,
                status: status || 'ACTIVE',
                availability,
                brand,
                condition,
                link,
                salePrice,
                type: type || category || null,
                categoryId: categoryId || null,
                metadata: metadata && Object.keys(metadata).length > 0 ? metadata : null,
                tenantId
            }
        });

        // 3. Attempt to Sync with Meta
        let metaSynced = false;
        let metaId = null;
        let metaError = null;

        try {
            const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
            if (!tenant?.accessToken || !tenant?.wabaId) {
                throw new Error('Tenant credentials missing for Meta Sync');
            }

            // 1. Dual-Read Strategy for Catalog ID
            let catalogId: string | null = null;

            // Try new Catalog table first
            const activeCatalog = await (prisma as any).catalog.findFirst({
                where: { tenantId, isDefault: true }
            }) || await (prisma as any).catalog.findFirst({
                where: { tenantId }
            });

            if (activeCatalog) {
                catalogId = activeCatalog.metaId;
                console.log(`[ProductCreate] Found catalog in Catalog table: ${catalogId}`);
            } else {
                // Fallback to legacy JSON field
                const rawIds = tenant.catalogueIds;
                if (rawIds) {
                    const parsedIds = typeof rawIds === 'string' ? JSON.parse(rawIds) : rawIds;
                    if (Array.isArray(parsedIds) && parsedIds.length > 0) {
                        catalogId = parsedIds[0] as string;
                        console.log(`[ProductCreate] Falling back to legacy catalogueIds: ${catalogId}`);
                    }
                }
            }

            if (!catalogId) {
                console.warn(`[ProductCreate] No Catalog ID configured for tenant ${tenantId}, skipping Meta creation.`);
                throw new Error('No Catalog ID configured for this tenant');
            }

            console.log(`[MetaProduct] Sending product ${product.id} to Meta Catalog: ${catalogId}`);
            const metaService = new MetaService(tenant.accessToken, tenant.phoneNumberId || '');

            // Convert price to cents (Micro-units technically but user said 100 -> 10000)
            const priceInCents = Math.round(Number(product.price) * 100);

            const metaResponse = await metaService.createProduct(catalogId, {
                name: product.title,
                description: product.description || undefined,
                image_url: product.imageUrl || '',
                price: priceInCents,
                currency: product.currency || 'INR',
                availability: product.availability || 'in stock',
                condition: product.condition || 'new',
                brand: product.brand || undefined,
                retailer_id: product.id, // Use local ID as retailer_id for easy sync/delete
                url: product.link || 'https://whatsapp.os' // Fallback
            });

            if (metaResponse?.id || (metaResponse as any).handle) {
                metaId = metaResponse.id || (metaResponse as any).handle;
                metaSynced = true;
                console.log(`[MetaProduct] Success: metaId=${metaId}`);

                // Update local product with metaId
                await prisma.product.update({
                    where: { id: product.id },
                    data: {
                        metaId: metaId,
                        lastSyncedAt: new Date()
                    }
                });
            }

        } catch (error: any) {
            console.error(`[MetaProduct] Sync failed for ${product.id}:`, error.message);
            metaError = error.message;
        }

        return {
            ...product,
            synced: metaSynced,
            metaError
        };
    }

    async update(id: string, tenantId: string, data: any) {
        const { title, description, price, currency, category, imageUrl, status, availability, brand, condition, link, salePrice, metaId, type, categoryId, ...metadata } = data;

        const updateData: any = {
            title,
            description,
            price,
            currency,
            category,
            imageUrl,
            status,
            availability,
            brand,
            condition,
            link,
            salePrice,
            metaId,
            type: type !== undefined ? type : undefined,
            categoryId: categoryId !== undefined ? categoryId : undefined
        };

        // Only update metadata if any extra fields are provided
        if (metadata && Object.keys(metadata).length > 0) {
            updateData.metadata = metadata;
        }

        return prisma.product.update({
            where: { id },
            data: updateData
        });
    }

    async delete(id: string, tenantId: string) {
        console.log(`[ProductDelete] Deleting product: ${id}`);
        const product = await prisma.product.findFirst({ where: { id, tenantId } });
        if (!product) throw new Error('Product not found');

        // Attempt to Delete from Meta
        if (product.metaId) {
            try {
                const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
                if (tenant?.accessToken) {
                    let catalogId: string | null = null;

                    // Try new Catalog table first
                    const activeCatalog = await (prisma as any).catalog.findFirst({
                        where: { tenantId, isDefault: true }
                    }) || await (prisma as any).catalog.findFirst({
                        where: { tenantId }
                    });

                    if (activeCatalog) {
                        catalogId = activeCatalog.metaId;
                    } else {
                        // Fallback to legacy JSON field
                        const rawIds = tenant.catalogueIds;
                        if (rawIds) {
                            const parsedIds = typeof rawIds === 'string' ? JSON.parse(rawIds) : rawIds;
                            if (Array.isArray(parsedIds) && parsedIds.length > 0) {
                                catalogId = parsedIds[0] as string;
                            }
                        }
                    }

                    if (catalogId) {
                        const metaService = new MetaService(tenant.accessToken, tenant.phoneNumberId || '');
                        await metaService.deleteProduct(catalogId, product.id); // Using retailer_id = product.id
                        console.log(`[MetaProduct] Deleted from Meta: ${product.metaId}`);
                    }
                }
            } catch (error: any) {
                console.warn(`[MetaProduct] Delete failed on Meta for ${product.id}:`, error.message);
            }
        }

        return prisma.product.delete({
            where: { id }
        });
    }

    async syncWithMeta(tenantId: string) {
        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });

        if (!tenant?.accessToken || !tenant?.wabaId) {
            throw new Error('WhatsApp credentials (WABA ID and Access Token) are missing.');
        }

        const metaService = new MetaService(tenant.accessToken, tenant.phoneNumberId || '');

        // Determine catalogues to sync (Dual-Read Strategy)
        let targetCatalogueIds: string[] = [];

        // Try Catalog table first
        const dbCatalogs = await (prisma as any).catalog.findMany({ where: { tenantId } });
        if (dbCatalogs.length > 0) {
            targetCatalogueIds = dbCatalogs.map((c: any) => c.metaId);
            console.log(`[SyncWithMeta] Found ${targetCatalogueIds.length} catalogs in Catalog table.`);
        } else {
            // Fallback to legacy JSON field
            const rawIds = tenant.catalogueIds;
            let parsedIds: any = rawIds;
            if (typeof rawIds === 'string') {
                try {
                    parsedIds = JSON.parse(rawIds);
                } catch (e) {
                    console.warn('Failed to parse catalogueIds from string', e);
                    parsedIds = [];
                }
            }

            if (Array.isArray(parsedIds) && parsedIds.length > 0) {
                targetCatalogueIds = parsedIds.filter((id: any) => typeof id === 'string' && id.trim() !== '');
                console.log(`[SyncWithMeta] Falling back to legacy catalogueIds: ${targetCatalogueIds.length} IDs.`);
            }
        }

        console.log('Target Catalogue IDs for Sync:', targetCatalogueIds);

        // If no configured IDs, fallback to fetching from Meta (auto-discovery)
        if (targetCatalogueIds.length === 0) {
            try {
                const result = await metaService.getCatalogues(tenant.wabaId);
                const catalogues = result.data || [];
                if (catalogues.length > 0) {
                    // Sync the first one by default if none configured
                    targetCatalogueIds.push(catalogues[0].id);
                    console.log(`No catalogue configured. Auto-selected first available catalogue: ${catalogues[0].name} (${catalogues[0].id})`);
                } else {
                    return { success: false, message: 'No catalogues found for this Business Account.' };
                }
            } catch (error) {
                console.error('Failed to fetch catalogues for auto-discovery.', error);
                throw new Error('Failed to fetch catalogues from Meta.');
            }
        }

        let totalSynced = 0;
        const syncedCatalogues = [];

        for (const catId of targetCatalogueIds) {
            console.log(`Syncing catalogue ID: ${catId}`);
            try {
                const result = await metaService.getProducts(catId);
                const metaProducts = result.data || [];

                for (const item of metaProducts) {
                    const priceString = item.price || '0';
                    const priceValue = parseFloat(priceString.replace(/[^0-9.]/g, ''));

                    await prisma.product.upsert({
                        where: {
                            metaId_tenantId: {
                                metaId: item.id,
                                tenantId
                            }
                        },
                        update: {
                            title: item.name,
                            description: item.description || '',
                            price: isNaN(priceValue) ? 0 : priceValue,
                            currency: item.currency || 'USD',
                            imageUrl: item.image_url,
                            status: 'ACTIVE',
                            lastSyncedAt: new Date(),
                            // category: 'Uncategorized' // Keep existing category if updating? Or overwrite? 
                            // The original code overwrites. I'll stick to that.
                        },
                        create: {
                            tenantId,
                            metaId: item.id,
                            title: item.name,
                            description: item.description || '',
                            price: isNaN(priceValue) ? 0 : priceValue,
                            currency: item.currency || 'USD',
                            imageUrl: item.image_url,
                            status: 'ACTIVE',
                            lastSyncedAt: new Date(),
                            category: 'Uncategorized'
                        }
                    });
                    totalSynced++;
                }
                syncedCatalogues.push(catId);

            } catch (error) {
                console.error(`Failed to sync catalogue ${catId}`, error);
                // Continue with other catalogues? Or fail?
                // Let's continue and report partial success if possible.
            }
        }

        return {
            success: true,
            message: `Synced ${totalSynced} products from ${syncedCatalogues.length} catalogues.`,
            catalogueId: syncedCatalogues[0] // Return the first one for backward compatibility or simplistic UI needs
        };
    }

    async addKnowledge(productId: string, tenantId: string, data: { title: string, type: string, content: string, url?: string }) {
        const product = await prisma.product.findFirst({ where: { id: productId, tenantId } });
        if (!product) throw new Error('Product not found');

        // Create a RAG Source linked to this product
        const source = await (prisma as any).ragSource.create({
            data: {
                tenantId,
                productId,
                title: data.title,
                type: data.type || 'BOT_DOC', 
                status: 'PROCESSED'
            }
        });

        // Trigger indexing (Simple chunking)
        const chunks = data.content.split(/\n\s*\n/);
        
        for (let i = 0; i < chunks.length; i++) {
            const chunkText = chunks[i];
            if (chunkText.trim().length < 10) continue;
            await (prisma as any).ragChunk.create({
                data: {
                    sourceId: source.id,
                    content: chunkText.trim(),
                    index: i
                }
            });
        }

        return source;
    }
}
