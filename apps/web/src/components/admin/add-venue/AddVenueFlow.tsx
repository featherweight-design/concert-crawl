'use client';

/**
 * Add a venue: Start, Basics, Source and Review in the step shell, then Gone
 * live. The venue is saved as a draft on Basics' first Continue (plan decision
 * 2), and the URL becomes `?id=…&step=basics` so a reload resumes it. Review is
 * never resumed: Source tests the page again on open, and only a passing test
 * makes Go live available. Icon and Guide land in later PRs; until then the
 * rail draws them as not-yet steps.
 */

import { useAuth } from '@clerk/nextjs';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { useIsPhone } from '@/components/admin/primitives';
import { usePageTitle } from '@/components/admin/shell/PageTitleContext';
import { slugify } from '@/components/admin/venues/details/details-rules';
import {
  createDraftVenue,
  draftVenueGuide,
  goLiveVenue,
  saveVenueGuide,
  saveVenueIcon,
  updateVenue,
} from '@/lib/actions/venues';
import type {
  GuideDrafts,
  GuideDraftSource,
} from '@/lib/admin/guide-drafts-schema';
import { capacityTypeLabel } from '@/components/admin/venues/details/details-rules';
import { AddVenueShell } from './AddVenueShell';
import { AskVenueSheet } from './AskVenueSheet';
import { BasicsStep } from './BasicsStep';
import { GoneLive } from './GoneLive';
import { GuideStep, type GuideStatus } from './GuideStep';
import { fetchGuideDraftProgress } from './guide-progress';
import {
  EMPTY_FIELDS,
  anyWritten,
  guidePayload,
  mergeRedraft,
  type GuideFields,
} from './guide-rules';
import { IconStep } from './IconStep';
import { ReviewStep } from './ReviewStep';
import { SourceStep } from './SourceStep';
import { useIconDrafts } from './useIconDrafts';
import type { TestState } from './source-test-rules';
import { StartScreen } from './StartScreen';
import { ADD_VENUE_HREF, setUpHref } from './asked-for-rules';
import {
  BASICS_FIELD_ORDER,
  basicsFieldId,
  EMPTY_BASICS,
  addVenueHref,
  basicsColumnsOf,
  basicsFormData,
  changedBasics,
  saveErrorOf,
  normalizeWebsite,
  validateBasics,
  type AddVenueStep,
  type BasicsColumns,
  type BasicsDraft,
  type BasicsErrors,
  type VenueSuggestion,
} from './add-venue-rules';

const COPY = ADMIN_COPY.addVenue;
const VENUES_HREF = '/admin/venues';
const SOURCE_STEP = 'source';

/** How often the Guide card asks how far the page read has got. */
const GUIDE_PROGRESS_POLL_MS = 2000;

export interface AddVenueDraft {
  id: string;
  basics: BasicsDraft;
  /** The step the address names: Source resumes there, anything else on Basics. */
  step?: 'basics' | 'source';
}

type SaveOutcome = {
  success: boolean;
  id?: string;
  field?: string;
  conflict?: boolean;
};

/** How many of the guide's nine sections have words. */
const guideCount = (fields: GuideFields): number =>
  [fields.insiderTip, ...Object.values(fields.chips)].filter(
    (text) => text.trim() !== '',
  ).length;

/** Moves focus to the first field Basics marked, so the error is announced. */
const focusFirstInvalid = (errors: BasicsErrors) => {
  const first = BASICS_FIELD_ORDER.find((key) => errors[key] !== undefined);
  if (first !== undefined)
    document.getElementById(basicsFieldId(first))?.focus();
};

export const AddVenueFlow = ({
  draft,
  suggestion = null,
}: {
  draft: AddVenueDraft | null;
  suggestion?: VenueSuggestion | null;
}) => {
  const router = useRouter();
  const phone = useIsPhone();
  const { setPageTitle, setPhoneBack } = usePageTitle();
  const [stage, setStage] = useState<
    'start' | 'basics' | 'source' | 'icon' | 'guide' | 'review'
  >(
    // Start adding it lands on Basics, the fan's words above the fields.
    draft === null
      ? suggestion === null
        ? 'start'
        : 'basics'
      : (draft.step ?? 'basics'),
  );
  const [venueId, setVenueId] = useState<string | null>(draft?.id ?? null);
  const [asking, setAsking] = useState(false);
  // What Source's test card last showed; null until the step reports. Review
  // is ready only on a passing test.
  const [source, setSource] = useState<TestState | null>(null);
  // The guide step's state lives here so Back and Continue keep it, and so a
  // second visit never spends a second draft (a model call).
  const [guideDrafts, setGuideDrafts] = useState<GuideDrafts | null>(null);
  const [guideFields, setGuideFields] = useState<GuideFields>(EMPTY_FIELDS);
  const [guideOpened, setGuideOpened] = useState(false);
  const [guideStatus, setGuideStatus] = useState<GuideStatus>('idle');
  const [redraftFailed, setRedraftFailed] = useState(false);
  // The pages the draft call has got through, polled while it runs and kept
  // for the failed card; null until the API reports any.
  const [guideSources, setGuideSources] = useState<GuideDraftSource[] | null>(
    null,
  );
  // True once a guide is on the server, so a cleared guide still sends its PUT.
  const [guideSaved, setGuideSaved] = useState(false);
  const guideDrafting = useRef(false);
  // The running draft's poll, so leaving the flow stops it.
  const guidePoll = useRef<ReturnType<typeof setInterval> | null>(null);
  const { getToken: getClerkToken } = useAuth();
  useEffect(
    () => () => {
      if (guidePoll.current !== null) clearInterval(guidePoll.current);
    },
    [],
  );
  const guideDraftsRef = useRef<GuideDrafts | null>(null);
  const [guideError, setGuideError] = useState<string | null>(null);
  const [going, setGoing] = useState(false);
  const [goLiveFailed, setGoLiveFailed] = useState<'failed' | 'robots' | null>(
    null,
  );
  const [gone, setGone] = useState<{
    crawlQueued: boolean | null;
    guide: 'published' | 'draft' | 'failed' | null;
  } | null>(null);
  const goingRef = useRef(false);
  // The icon saved on step 3, as Review's line; null when skipped.
  const [iconLine, setIconLine] = useState<string | null>(null);
  const [iconSaving, setIconSaving] = useState(false);
  const [basics, setBasics] = useState<BasicsDraft>(
    draft?.basics ?? EMPTY_BASICS,
  );
  const icon = useIconDrafts(basics.capacityType);
  const [saved, setSaved] = useState<BasicsColumns | null>(
    draft === null ? null : basicsColumnsOf(draft.basics),
  );
  // A saved link is the admin's, never remade from the name.
  const [slugEdited, setSlugEdited] = useState(draft !== null);
  const [errors, setErrors] = useState<BasicsErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // State is stale inside a click's closure, so a second tap before the
  // re-render would start a second create; the ref closes that window.
  const saving = useRef(false);
  // The draft's id the moment a create returns, before `venueId` re-renders.
  const idRef = useRef<string | null>(draft?.id ?? null);

  // Set it up on Start changes only `?from=`, so the suggestion arrives here
  // as a prop and Basics opens under it.
  const suggestionId = suggestion?.id ?? null;
  useEffect(() => {
    if (suggestionId !== null)
      setStage((prev) => (prev === 'start' ? 'basics' : prev));
  }, [suggestionId]);

  // "Venues / Add a venue" (`basics-desktop`'s crumbs).
  useEffect(() => {
    setPageTitle(COPY.crumb);
    return () => setPageTitle(null);
  }, [setPageTitle]);
  // The phone's Start draws "‹ Venues" in place of the title bar.
  useEffect(() => {
    setPhoneBack({ label: ADMIN_COPY.venuesList.title, href: VENUES_HREF });
    return () => setPhoneBack(null);
  }, [setPhoneBack]);

  const change = (patch: Partial<BasicsDraft>) => {
    const next = { ...basics, ...patch };
    // A new calendar page is a new source: it has to pass its own test.
    if (patch.website !== undefined) setSource(null);
    if (patch.slug !== undefined) setSlugEdited(true);
    else if (patch.name !== undefined && !slugEdited) {
      next.slug = slugify(patch.name);
    }
    setBasics(next);
    // An edited field's error goes with the edit.
    setErrors((prev) => {
      const rest = { ...prev };
      for (const key of Object.keys(patch)) {
        if (
          key === 'name' ||
          key === 'slug' ||
          key === 'capacity' ||
          key === 'website'
        ) {
          delete rest[key];
        }
      }
      if (patch.name !== undefined && !slugEdited) delete rest.slug;
      return rest;
    });
    setFormError(null);
  };

  /** True once Basics is saved as shown; false when it can't be. */
  const save = async (): Promise<boolean> => {
    if (saving.current) return false;
    const found = validateBasics(basics);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      focusFirstInvalid(found);
      return false;
    }
    const next = basicsColumnsOf(basics);
    const keys = changedBasics(next, saved);
    if (keys.length === 0) return true;
    saving.current = true;
    setBusy(true);
    let outcome: SaveOutcome;
    try {
      const body = basicsFormData(next, keys);
      outcome =
        venueId === null
          ? await createDraftVenue(body)
          : await updateVenue(venueId, body);
    } catch {
      outcome = { success: false };
    }
    saving.current = false;
    setBusy(false);
    if (!outcome.success) {
      const field = saveErrorOf(outcome);
      if (field !== null) {
        setErrors(field);
        focusFirstInvalid(field);
      } else setFormError(COPY.errors.saveFailed);
      return false;
    }
    setSaved(next);
    if (venueId === null && outcome.id !== undefined) {
      setVenueId(outcome.id);
      idRef.current = outcome.id;
      // The link is set once saved; a later name edit no longer remakes it.
      setSlugEdited(true);
      // A replace, so Back leaves the flow rather than returning to an
      // unsaved Basics (plan decision 2).
      router.replace(addVenueHref(outcome.id, 'basics'));
    }
    return true;
  };

  // Continue: Basics saved as shown, then Source, which tests the page at once.
  const toSource = async () => {
    if (!(await save())) return;
    const id = venueId ?? idRef.current;
    if (id === null) return;
    openSource(id);
  };

  // Icon's Continue: the chosen draft and hero setting saved, then Review.
  // Nothing chosen is the same as Skip.
  const saveIcon = async () => {
    if (venueId === null || iconSaving) return;
    const picked = icon.picked;
    if (picked === null) {
      setStage('guide');
      return;
    }
    setIconSaving(true);
    const outcome = await saveVenueIcon(venueId, {
      glyphSvg: picked.svg,
      heroSetting: icon.setting,
    });
    setIconSaving(false);
    if (!outcome.ok) {
      icon.fail(outcome.error ?? COPY.icon.saveFailed);
      return;
    }
    setIconLine(
      COPY.review.iconChosen(picked.label, capacityTypeLabel(icon.setting)),
    );
    setStage('guide');
  };

  // Source tests the page again on every open, so what it showed before goes.
  const openSource = (id: string) => {
    setSource(null);
    setGoLiveFailed(null);
    setStage('source');
    router.replace(addVenueHref(id, SOURCE_STEP));
  };

  const goLive = async () => {
    if (goingRef.current || venueId === null) return;
    goingRef.current = true;
    setGoing(true);
    setGoLiveFailed(null);
    const outcome = await goLiveVenue(venueId);
    goingRef.current = false;
    setGoing(false);
    if (outcome.ok)
      setGone({ crawlQueued: outcome.crawlQueued, guide: outcome.guide });
    else if (outcome.reason === 'live') router.push(`/admin/venues/${venueId}`);
    else setGoLiveFailed(outcome.reason);
  };

  // A full load, so the next venue starts with none of this one's state.
  const addAnother = () => {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load is the point: a client push would keep this flow's state
    window.location.href = '/admin/venues/new';
  };

  // One draft call at a time, owned here so a remount of the step never makes a
  // second one; the late result merges into the fields as they are now.
  const draftGuide = async (again: boolean) => {
    if (guideDrafting.current || venueId === null) return;
    guideDrafting.current = true;
    setGuideStatus('drafting');
    setRedraftFailed(false);
    setGuideSources(null);
    // The call is one long server action, so its pages are read from a
    // progress record the API keeps under this id, by a plain fetch (a second
    // server action would queue behind the draft). A poll that fails or
    // overlaps is skipped, never an error; once the draft ends, a late poll
    // is ignored so it cannot overwrite the outcome's pages.
    const runId = crypto.randomUUID();
    let polling = false;
    let live = true;
    const stop = () => {
      live = false;
      if (guidePoll.current !== null) clearInterval(guidePoll.current);
      guidePoll.current = null;
    };
    guidePoll.current = setInterval(() => {
      if (polling) return;
      polling = true;
      void fetchGuideDraftProgress(getClerkToken, venueId, runId)
        .then((sources) => {
          if (live && sources !== null) setGuideSources(sources);
        })
        .finally(() => {
          polling = false;
        });
    }, GUIDE_PROGRESS_POLL_MS);
    const outcome = await draftVenueGuide(venueId, runId).finally(stop);
    guideDrafting.current = false;
    if (!outcome.ok) {
      if (outcome.sources !== undefined) setGuideSources(outcome.sources);
      setRedraftFailed(again);
      setGuideStatus(again ? 'ready' : 'failed');
      return;
    }
    setGuideFields((prev) =>
      mergeRedraft(prev, guideDraftsRef.current, outcome.data),
    );
    guideDraftsRef.current = outcome.data;
    setGuideDrafts(outcome.data);
    // Pages that gave nothing keep the Nothing-to-draft card until the admin
    // chooses to write; any draft opens the fields.
    if (outcome.data.sections.some((section) => section.state !== 'blank')) {
      setGuideOpened(true);
    }
    setGuideStatus('ready');
  };

  // Guide's Continue saves what was written (a draft: publishing stays a
  // separate step) and moves on. Nothing written and nothing saved before sends
  // nothing; a guide saved earlier and since cleared sends its empty PUT. A
  // failed save keeps the admin here with the words they typed.
  const continueGuide = async () => {
    if (venueId === null || saving.current) return;
    if (!anyWritten(guideFields) && !guideSaved) {
      setStage('review');
      return;
    }
    saving.current = true;
    setBusy(true);
    setGuideError(null);
    const outcome = await saveVenueGuide(venueId, guidePayload(guideFields));
    saving.current = false;
    setBusy(false);
    if (!outcome.success) {
      setGuideError(outcome.error ?? COPY.guide.saveFailed);
      return;
    }
    setGuideSaved(anyWritten(guideFields));
    setStage('review');
  };

  // From Source, Back returns to Basics. Before the draft exists, Back returns
  // to Start; after, it saves any edits
  // ("Saved as you go") and leaves for Venues, where the draft waits under
  // Drafts. An edit that can't be saved keeps the admin here with its error.
  const back = async () => {
    if (stage === 'review') {
      setGoLiveFailed(null);
      setStage('guide');
    } else if (stage === 'guide') {
      if (venueId !== null) setStage('icon');
    } else if (stage === 'icon') {
      if (venueId !== null) openSource(venueId);
    } else if (stage === 'source') {
      setStage('basics');
      if (venueId !== null) router.replace(addVenueHref(venueId, 'basics'));
    } else if (venueId === null) {
      setErrors({});
      setFormError(null);
      setStage('start');
      // The list picks the next one: the fan's words go with the link.
      if (suggestion !== null) router.replace(ADD_VENUE_HREF);
    } else if (await save()) router.push(VENUES_HREF);
  };

  if (stage === 'start') {
    return (
      <StartScreen
        phone={phone}
        onStart={() => setStage('basics')}
        onSetUp={(venue) => {
          // A replace, as Start from scratch adds no history entry either:
          // Back leaves the flow.
          router.replace(setUpHref(venue.feedbackId));
        }}
      />
    );
  }
  if (gone !== null && venueId !== null) {
    return (
      <GoneLive
        phone={phone}
        id={venueId}
        name={basics.name.trim() || COPY.rail.unnamed}
        slug={basics.slug}
        crawlQueued={gone.crawlQueued}
        guide={gone.guide}
        onAddAnother={addAnother}
      />
    );
  }
  const onSource = stage === 'source' && venueId !== null;
  const onIcon = stage === 'icon' && venueId !== null;
  const onGuide = stage === 'guide' && venueId !== null;
  const onReview = stage === 'review' && venueId !== null;
  const found = source?.kind === 'found' ? source.result.found : null;
  const step = onReview
    ? 'review'
    : onGuide
      ? 'guide'
      : onIcon
        ? 'icon'
        : onSource
          ? 'source'
          : 'basics';
  const doneSteps = new Set<AddVenueStep>();
  if (saved !== null) doneSteps.add('basics');
  if (saved !== null && found !== null) doneSteps.add('source');
  if (iconLine !== null) doneSteps.add('icon');
  if (guideSaved) doneSteps.add('guide');
  return (
    <>
      <AddVenueShell
        phone={phone}
        step={step}
        done={doneSteps}
        name={basics.name}
        busy={busy || going || iconSaving}
        onBack={() => void back()}
        onContinue={() =>
          onReview
            ? void goLive()
            : onGuide
              ? void continueGuide()
              : onIcon
                ? void saveIcon()
                : onSource
                  ? setStage('icon')
                  : void toSource()
        }
        onSkip={
          onGuide
            ? () => setStage('review')
            : onIcon
              ? () => setStage('guide')
              : undefined
        }
        continueDisabled={
          onReview
            ? found === null
            : onSource && (source === null || source.kind === 'running')
        }
        continueLabel={onReview ? COPY.review.goLive : COPY.footer.continue}
        busyLabel={going ? COPY.review.going : COPY.footer.saving}
      >
        {onGuide ? (
          <GuideStep
            phone={phone}
            status={guideStatus}
            redraftFailed={redraftFailed}
            sources={guideSources}
            drafts={guideDrafts}
            fields={guideFields}
            opened={guideOpened}
            saveError={guideError}
            onDraft={(again) => void draftGuide(again)}
            onFields={setGuideFields}
            onOpened={() => setGuideOpened(true)}
            onSkip={() => setStage('review')}
          />
        ) : onIcon ? (
          <IconStep
            phone={phone}
            venueId={venueId}
            venueName={basics.name}
            icon={icon}
            onSkip={() => setStage('guide')}
          />
        ) : onReview ? (
          <ReviewStep
            phone={phone}
            basics={basics}
            found={found}
            going={going}
            iconLine={iconLine}
            failed={goLiveFailed}
            onRetry={() => void goLive()}
            onEditBasics={() => {
              setGoLiveFailed(null);
              setStage('basics');
              router.replace(addVenueHref(venueId, 'basics'));
            }}
            onEditSource={() => openSource(venueId)}
            onSaveDraft={() => router.push(VENUES_HREF)}
            guideLine={
              guideSaved
                ? COPY.review.guideSaved(guideCount(guideFields))
                : null
            }
          />
        ) : onSource ? (
          <SourceStep
            phone={phone}
            venueId={venueId}
            venueName={basics.name}
            pageUrl={normalizeWebsite(basics.website) ?? basics.website}
            onPageSaved={(url) => {
              setBasics((prev) => ({ ...prev, website: url }));
              setSaved((prev) =>
                prev === null ? prev : { ...prev, websiteUrl: url },
              );
            }}
            onAsk={() => setAsking(true)}
            onStateChange={setSource}
          />
        ) : (
          <BasicsStep
            phone={phone}
            draft={basics}
            errors={errors}
            formError={formError}
            busy={busy}
            onChange={change}
            suggestion={suggestion}
          />
        )}
      </AddVenueShell>
      {asking && venueId !== null && (
        <AskVenueSheet
          phone={phone}
          venueId={venueId}
          venueName={basics.name}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
};
