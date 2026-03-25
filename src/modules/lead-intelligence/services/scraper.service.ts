import puppeteer from 'puppeteer';
import * as cheerio from 'cheerio';
import axios from 'axios';
import prisma from '../../../config/database';

import * as fs from 'fs';
import * as path from 'path';

export class ScraperService {
    async scrapeWebsite(tenantId: string, url: string) {
        let homepageContent = '';
        let screenshotPath = '';
        const screenshotDir = path.join(process.cwd(), 'public', 'screenshots');
        
        if (!fs.existsSync(screenshotDir)) {
            fs.mkdirSync(screenshotDir, { recursive: true });
        }

        try {
            const browser = await puppeteer.launch({ 
                headless: true,
                args: ['--no-sandbox', '--disable-setuid-sandbox']
            });
            const page = await browser.newPage();
            await page.setViewport({ width: 1280, height: 800 });
            await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
            
            homepageContent = await page.content();
            
            // Phase 3: Take Screenshot
            const fileName = `${tenantId}-${Date.now()}.png`;
            const fullPath = path.join(screenshotDir, fileName);
            await page.screenshot({ path: fullPath, fullPage: false });
            screenshotPath = `/screenshots/${fileName}`;
            
            await browser.close();
        } catch (e) {
            console.error(`Puppeteer failed for ${url}, falling back to axios:`, (e as Error).message);
            try {
                const response = await axios.get(url, { timeout: 10000 });
                homepageContent = response.data;
            } catch (axiosError) {
                console.error(`Axios also failed for ${url}:`, (axiosError as Error).message);
            }
        }

        if (!homepageContent) {
            return await prisma.scrapedData.create({
                data: { tenantId, url, status: 'FAILED' }
            });
        }

        const $ = cheerio.load(homepageContent);
        const contactLinks = this.findContactPages($, url);
        const techStack = this.detectTechStack($, homepageContent);
        
        let aggregatedEmails = this.extractEmails(homepageContent);
        let aggregatedPhones = this.extractPhones(homepageContent);
        let socialLinks = this.extractSocialLinks($);
        let cumulativeText = this.cleanTextContent($);

        // Deep Crawl: Visit up to 2 discovered contact pages
        const pagesToVisit = contactLinks.slice(0, 2);
        for (const subUrl of pagesToVisit) {
            try {
                console.log(`[Scraper] Deep diving into: ${subUrl}`);
                const response = await axios.get(subUrl, { timeout: 10000 });
                const subContent = response.data;
                const $sub = cheerio.load(subContent);
                
                aggregatedEmails = Array.from(new Set([...aggregatedEmails, ...this.extractEmails(subContent)]));
                aggregatedPhones = Array.from(new Set([...aggregatedPhones, ...this.extractPhones(subContent)]));
                
                const subSocials = this.extractSocialLinks($sub);
                socialLinks = { ...subSocials, ...socialLinks }; // Merge
                cumulativeText += " " + this.cleanTextContent($sub);
            } catch (err) {
                console.warn(`[Scraper] Failed to crawl sub-page ${subUrl}:`, (err as Error).message);
            }
        }

        return await prisma.scrapedData.create({
            data: {
                tenantId,
                url,
                emails: aggregatedEmails,
                phones: aggregatedPhones,
                socialLinks,
                techStack,
                screenshotUrl: screenshotPath,
                textContent: cumulativeText.substring(0, 10000), // Cap for DB
                status: 'COMPLETED'
            }
        });
    }

    private detectTechStack($: any, html: string): any {
        const stack: string[] = [];
        
        // Fingerprints
        if (html.includes('wp-content')) stack.push('WordPress');
        if (html.includes('cdn.shopify.com')) stack.push('Shopify');
        if (html.includes('_next/static')) stack.push('Next.js');
        if (html.includes('react.production.min.js') || html.includes('data-react-helmet')) stack.push('React');
        if (html.includes('vtex')) stack.push('VTEX');
        if (html.includes('wix.com')) stack.push('Wix');
        if (html.includes('squarespace.com')) stack.push('Squarespace');
        if (html.includes('elementor')) stack.push('Elementor');
        if (html.includes('woo-commerce')) stack.push('WooCommerce');
        
        // Headers/Meta
        const generator = $('meta[name="generator"]').attr('content');
        if (generator) stack.push(generator);
        
        return Array.from(new Set(stack));
    }

    private findContactPages($: any, baseUrl: string): string[] {
        const contactPatterns = ['contact', 'about', 'location', 'reach', 'info'];
        const links: string[] = [];
        $('a[href]').each((_: any, el: any) => {
            const href = $(el).attr('href') || '';
            const isContact = contactPatterns.some(p => href.toLowerCase().includes(p));
            if (isContact) {
                try {
                    const fullUrl = new URL(href, baseUrl).toString();
                    if (fullUrl.startsWith(baseUrl)) links.push(fullUrl);
                } catch {}
            }
        });
        return Array.from(new Set(links));
    }

    private extractEmails(html: string): string[] {
        const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
        return Array.from(new Set(html.match(emailRegex) || []));
    }

    private extractPhones(html: string): string[] {
        // Broadening for international and local formats
        const phoneRegex = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}|\+?\d{10,14}/g;
        return Array.from(new Set(html.match(phoneRegex) || []));
    }

    private extractSocialLinks($: any): any {
        const links: any = {};
        $('a[href]').each((_: any, el: any) => {
            const href = $(el).attr('href') || '';
            if (href.includes('facebook.com')) links.facebook = href;
            if (href.includes('instagram.com')) links.instagram = href;
            if (href.includes('linkedin.com')) links.linkedin = href;
            if (href.includes('twitter.com') || href.includes('x.com')) links.twitter = href;
            
            // Senior Developer Touch: WhatsApp API Detection
            if (href.includes('wa.me/') || href.includes('api.whatsapp.com/send')) {
                links.whatsapp = href;
            }
        });
        return links;
    }

    private cleanTextContent($: any): string {
        $('script, style', 'head').remove();
        return $('body').text().replace(/\s+/g, ' ').trim();
    }
}

export const scraperService = new ScraperService();
