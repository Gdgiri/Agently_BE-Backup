import axios from 'axios';
import sharp from 'sharp';

export interface NormalizedImage {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}

/**
 * 🛡️ UNIVERSAL IMAGE NORMALIZER
 * Detects problematic formats (WebP, AVIF) and converts them to high-resolution JPG.
 * Returns the raw buffer, mimeType, and a suggested fileName.
 */
export async function normalizeImage(urlOrBuffer: string | Buffer): Promise<NormalizedImage | null> {
  try {
    let sourceBuffer: Buffer;
    let originalName = 'image.jpg';

    // 1. Download or Use Buffer
    if (typeof urlOrBuffer === 'string' && urlOrBuffer.startsWith('http')) {
      console.log(`[ImageNormalizer] 🌐 Downloading: ${urlOrBuffer}`);
      const response = await axios.get(urlOrBuffer, { responseType: 'arraybuffer' });
      sourceBuffer = Buffer.from(response.data);
      
      const contentType = response.headers['content-type']?.toLowerCase();
      console.log(`[ImageNormalizer] 📄 Header Content-Type: ${contentType}`);

      // Try to extract filename
      const urlParts = urlOrBuffer.split('/');
      originalName = urlParts[urlParts.length - 1].split('?')[0] || 'image.jpg';

      // If it's already a safe format according to headers AND extension, we might skip conversion
      // But for 100% reliability as requested, we will still process it through sharp to ensure it's a valid JPG.
    } else if (urlOrBuffer instanceof Buffer) {
      sourceBuffer = urlOrBuffer;
    } else {
      throw new Error('Unsupported input type for normalization');
    }

    // 2. Perform Conversion
    // We force conversion to JPEG for maximum compatibility with Meta Media API
    console.log(`[ImageNormalizer] 📸 Converting to high-quality JPEG...`);
    const convertedBuffer = await sharp(sourceBuffer)
      .toFormat('jpeg', { quality: 90 })
      .toBuffer();

    // Ensure filename ends in .jpg
    const safeName = originalName.includes('.') 
      ? originalName.replace(/\.[^/.]+$/, ".jpg") 
      : `${originalName}.jpg`;

    console.log(`[ImageNormalizer] ✅ Normalized Successful: ${safeName} (${convertedBuffer.length} bytes)`);
    
    return {
      buffer: convertedBuffer,
      mimeType: 'image/jpeg',
      fileName: safeName
    };

  } catch (error: any) {
    console.error(`[ImageNormalizer] ❌ Normalization failed:`, error.message);
    return null;
  }
}
