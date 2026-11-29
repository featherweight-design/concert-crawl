'use client';

import { useState } from 'react';
import { AuthHeading, AuthPage } from './AuthPage';
import { AuthField, PasswordField } from './AuthField';
import { CodeBoxes } from './CodeBoxes';
import { ConsentCheck, LegalLink } from './ConsentCheck';
import {
  AppliedChip,
  GoogleButton,
  LinkButton,
  OrDivider,
  PrimaryButton,
  SecondaryButton,
} from './AuthButtons';
import { AuthBanner, StepTrail } from './AuthNotices';
import { LegalSheet } from './LegalSheet';
import { StrengthPanel } from './StrengthPanel';
import { AUTH_FLOW_COPY } from './definitions/copy';
import { SIGN_UP_COPY } from '@/app/sign-up/definitions/copy';
import type { Strength, StrengthReading } from '@/lib/auth/password';

const COPY = AUTH_FLOW_COPY;

function reading(
  strength: Strength,
  length: boolean,
  numberOrSymbol: boolean,
  common: boolean,
): StrengthReading {
  return {
    strength,
    commonOk: common,
    guides: { length, numberOrSymbol, common },
  };
}

const READINGS = [
  reading('short', false, false, false),
  reading('weak', true, false, false),
  reading('good', true, true, true),
  reading('strong', true, true, true),
];

/** The strength panel at each reading, then Weak with a refusal line in its slot. */
function StrengthGallery() {
  return (
    <>
      {READINGS.map((each) => (
        <StrengthPanel
          key={each.strength}
          reading={each}
          line={undefined}
          live=""
          ids={false}
        />
      ))}
      <StrengthPanel
        reading={reading('weak', true, false, false)}
        line={SIGN_UP_COPY.errors.weak}
        live=""
        ids={false}
      />
    </>
  );
}

/**
 * Every piece in every state (`09-parts`), in the one page shape. A preview
 * for the contact sheet and for review; the real screens join it route by
 * route. Mounted only in development (`app/sign-in/parts`).
 */
export function AuthParts() {
  const [agreed, setAgreed] = useState(false);
  const [code, setCode] = useState('48');
  const [legal, setLegal] = useState<'terms' | 'privacy' | null>(null);
  return (
    <AuthPage venueCount={21}>
      <StepTrail step={2} total={3} />
      <AuthHeading
        eyebrow="Parts"
        eyebrowTone="signal"
        title="Every piece, every state"
        sub="Preview only."
      />
      <AuthBanner>{COPY.offline}</AuthBanner>
      <GoogleButton />
      <OrDivider />
      <AuthField label="Email" type="email" placeholder="you@example.com" />
      <AuthField
        label="Email"
        defaultValue="not an email"
        error="Enter an email like you@example.com."
      />
      <AuthField label="Email" disabled defaultValue="locked@example.com" />
      <PasswordField label="Password" defaultValue="hunter2hunter2" />
      <StrengthGallery />
      <CodeBoxes value={code} onChange={setCode} />
      <CodeBoxes
        value="123456"
        onChange={() => {}}
        error="That code isn’t right."
      />
      <ConsentCheck checked={agreed} onChange={setAgreed}>
        {COPY.consent.lead}
        <LegalLink href="/legal/terms" onClick={() => setLegal('terms')}>
          {COPY.consent.terms}
        </LegalLink>
        {COPY.consent.and}
        <LegalLink href="/legal/privacy" onClick={() => setLegal('privacy')}>
          {COPY.consent.privacy}
        </LegalLink>
        {COPY.consent.end}
      </ConsentCheck>
      <ConsentCheck
        checked={false}
        onChange={() => {}}
        error={COPY.consent.error}
      >
        {COPY.consent.lead}
        {COPY.consent.terms}
        {COPY.consent.end}
      </ConsentCheck>
      <PrimaryButton>{COPY.parts.continue}</PrimaryButton>
      <PrimaryButton done doneLabel={COPY.parts.youreIn} />
      <PrimaryButton disabled>{COPY.parts.continue}</PrimaryButton>
      <SecondaryButton emphasis>{COPY.parts.useCode}</SecondaryButton>
      <LinkButton>{COPY.parts.forgot}</LinkButton>
      <AppliedChip />
      <StepTrail step={3} total={3} done />
      <LegalSheet
        open={legal !== null}
        onClose={() => setLegal(null)}
        title={
          legal === 'privacy' ? COPY.parts.privacyTitle : COPY.parts.termsTitle
        }
      >
        <p className="m-0 text-sm text-fg-muted">{COPY.parts.legalBody}</p>
      </LegalSheet>
    </AuthPage>
  );
}
