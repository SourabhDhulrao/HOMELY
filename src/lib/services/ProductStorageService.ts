import { mkdir, writeFile } from 'fs/promises';
import path from 'path';
import { isSupabaseConfigured, supabaseAdmin } from '../supabase';

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
]);

export const MAX_IMAGE_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const PRODUCT_IMAGES_BUCKET = 'product-images';

export interface StoredImageResult {
  url: string;
  originalName: string;
  storage: 'supabase' | 'local';
}

export class ProductStorageService {
  /**
   * Validates image files server-side before storing.
   */
  public static validateFiles(files: File[]): string | null {
    if (!files || files.length === 0) {
      return 'No image files provided for upload.';
    }

    for (const file of files) {
      if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
        return `Invalid file type "${file.type || 'unknown'}" for "${file.name}". Only JPEG, PNG, WEBP, AVIF, and GIF images are permitted.`;
      }
      if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
        return `File "${file.name}" exceeds the 5MB size limit.`;
      }
    }
    return null;
  }

  /**
   * Uploads one or more product images to the existing Supabase Storage bucket ('product-images'),
   * falling back to /public/uploads/ in local environments when Supabase is unconfigured.
   */
  public static async uploadProductImages(files: File[]): Promise<StoredImageResult[]> {
    const validationErr = this.validateFiles(files);
    if (validationErr) {
      throw new Error(validationErr);
    }

    const results: StoredImageResult[] = [];
    const remainingFiles: File[] = [];

    if (isSupabaseConfigured && supabaseAdmin) {
      try {
        const { data: buckets } = await supabaseAdmin.storage.listBuckets();
        const hasBucket = buckets?.some((b) => b.name === PRODUCT_IMAGES_BUCKET);
        if (!hasBucket) {
          await supabaseAdmin.storage.createBucket(PRODUCT_IMAGES_BUCKET, { public: true });
        }

        for (const file of files) {
          const buffer = Buffer.from(await file.arrayBuffer());
          const sanitized = (file.name || 'product-image.jpg').replace(/[^a-zA-Z0-9.-]/g, '_');
          const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}-${sanitized}`;

          const { error: uploadErr } = await supabaseAdmin.storage
            .from(PRODUCT_IMAGES_BUCKET)
            .upload(fileName, buffer, {
              contentType: file.type,
              upsert: true,
            });

          if (!uploadErr) {
            const { data: publicUrlData } = supabaseAdmin.storage
              .from(PRODUCT_IMAGES_BUCKET)
              .getPublicUrl(fileName);

            if (publicUrlData?.publicUrl) {
              results.push({
                url: publicUrlData.publicUrl,
                originalName: file.name,
                storage: 'supabase',
              });
              continue;
            }
          }
          remainingFiles.push(file);
        }
      } catch (sbErr) {
        console.warn('Supabase Storage upload warning, falling back to local storage:', sbErr);
        remainingFiles.push(...files.slice(results.length));
      }
    } else {
      remainingFiles.push(...files);
    }

    if (remainingFiles.length > 0) {
      if (process.env.VERCEL) {
        throw new Error(
          'Supabase Storage upload failed on serverless deployment. Ensure SUPABASE_SERVICE_ROLE_KEY is configured and the "product-images" bucket is accessible, or paste an image URL directly.'
        );
      }
      const uploadDir = path.join(process.cwd(), 'public', 'uploads');
      await mkdir(uploadDir, { recursive: true });

      for (const file of remainingFiles) {
        const buffer = Buffer.from(await file.arrayBuffer());
        const originalName = file.name || 'product-image.jpg';
        const sanitizedName = originalName.replace(/[^a-zA-Z0-9.-]/g, '_');
        const uniqueName = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}-${sanitizedName}`;
        const filePath = path.join(uploadDir, uniqueName);

        await writeFile(filePath, buffer);
        results.push({
          url: `/uploads/${uniqueName}`,
          originalName: file.name,
          storage: 'local',
        });
      }
    }

    return results;
  }
}
