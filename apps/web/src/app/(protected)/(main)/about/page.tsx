import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { FEATURE_CARDS } from '@/lib/definitions/about';
import { isFeatureEnabled } from '@/lib/feature-flags';
import { WhatsNewPage } from '@/components/consumer/whats-new/WhatsNewPage';
import { MarkAboutSeen } from '@/components/consumer/whats-new/MarkAboutSeen';

export const metadata: Metadata = {
  title: 'What you can do here | Concert Crawl',
  description: 'The big stuff, one card each.',
};

export default async function AboutRoute() {
  // `release-notes` defaults on, so a failed flag read leaves the page up.
  if (!(await isFeatureEnabled('release-notes'))) notFound();

  return (
    <>
      <MarkAboutSeen />
      <WhatsNewPage cards={FEATURE_CARDS} />
    </>
  );
}
