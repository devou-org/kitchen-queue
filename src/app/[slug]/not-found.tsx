'use client';

import { useParams } from 'next/navigation';
import { NotFoundView } from '@/components/ui/NotFoundView';

export default function TenantNotFound() {
  const params = useParams();
  const rawSlug = params?.slug;
  const slug = Array.isArray(rawSlug) ? rawSlug[0] : rawSlug;

  return <NotFoundView slug={slug} />;
}
