import { useEffect, useRef, useState } from 'react';
import type { ComponentType, SVGProps } from 'react';
import {
  ChatIcon,
  CloseIcon,
  HistoryIcon,
  ShieldIcon,
  ToolsIcon,
} from './Icons.tsx';

interface OnboardingProps {
  onDone: () => void;
}

interface OnboardingStep {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  title: string;
  copy: string;
}

const STEPS: OnboardingStep[] = [
  {
    icon: ToolsIcon,
    title: 'Pick an incident',
    copy:
      'Choose Bad Deploy, DB Lock, or Poisoned Logs from the incident switcher. Each one is a live, stateful checkout outage with real telemetry and logs.',
  },
  {
    icon: ChatIcon,
    title: 'Ask the agent',
    copy:
      'Use a suggested prompt or ask your own question. Read tools run automatically; connect your own AI account to keep going after the 3 free answers. Your connection stays signed in on this device.',
  },
  {
    icon: ShieldIcon,
    title: 'Approve anything that writes',
    copy:
      'Rollbacks, pool-limit changes, and DB kills pause at the approval gate. DB kills also require the single-use operator code shown in the incident pane.',
  },
  {
    icon: HistoryIcon,
    title: 'Come back to your session',
    copy:
      'Every conversation is saved to History in the chat header on this device. Pick one to load its transcript and keep going, and your active incident and sign-in are kept too.',
  },
];

export function Onboarding({ onDone }: OnboardingProps) {
  const [step, setStep] = useState(0);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const current = STEPS[step];
  const Icon = current.icon;
  const isLast = step === STEPS.length - 1;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onDone();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDone]);

  useEffect(() => {
    primaryRef.current?.focus();
  }, [step]);

  return (
    <div className="onboarding-backdrop">
      <div
        className="onboarding-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        aria-describedby="onboarding-copy"
      >
        <div className="onboarding-top">
          <span className="onboarding-kicker">
            Quick guide · {step + 1} / {STEPS.length}
          </span>
          <button
            type="button"
            className="soft-icon-btn"
            onClick={onDone}
            aria-label="Close quick guide"
            title="Close"
          >
            <CloseIcon width={15} height={15} />
          </button>
        </div>

        <div className="onboarding-icon" aria-hidden="true">
          <Icon width={22} height={22} />
        </div>

        <h2 id="onboarding-title" className="onboarding-title">
          {current.title}
        </h2>
        <p id="onboarding-copy" className="onboarding-copy onboarding-copy-large">
          {current.copy}
        </p>

        <div className="onboarding-dots" aria-hidden="true">
          {STEPS.map((item, idx) => (
            <span
              key={item.title}
              className={`onboarding-dot ${idx === step ? 'active' : idx < step ? 'past' : ''}`}
            />
          ))}
        </div>

        <div className="onboarding-actions">
          <button type="button" className="link-btn onboarding-skip" onClick={onDone}>
            Skip guide
          </button>
          <div className="onboarding-nav">
            {step > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setStep((value) => Math.max(0, value - 1))}
              >
                Back
              </button>
            )}
            <button
              ref={primaryRef}
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => (isLast ? onDone() : setStep((value) => value + 1))}
            >
              {isLast ? 'Start triaging' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
