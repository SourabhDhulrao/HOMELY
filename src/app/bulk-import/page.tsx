import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function BulkImportShortcutPage() {
  redirect('/admin/products/bulk-import');
}

