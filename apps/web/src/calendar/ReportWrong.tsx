import type { Occurrence } from '@tasks/core';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { inputClass, neutralTone, quietButton } from '../components/form-controls.tsx';
import { describeError } from '../lib/api.ts';
import { reportWrong } from '../lib/events.ts';
import { newId } from '../lib/mutations.ts';

/** "Something's wrong": says that the calendar shows this class wrongly, with an optional line. */
export function ReportWrong({ occurrence, offline }: { occurrence: Occurrence; offline: boolean }) {
  const [step, setStep] = useState<'closed' | 'open' | 'sending' | 'noted'>('closed');
  const [text, setText] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  // Kept while the box is open, so Send again after a lost answer is the same report.
  const [id] = useState(newId);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const isOpen = step === 'open' || step === 'sending';
  useEffect(() => {
    if (isOpen) input.current?.focus();
  }, [isOpen]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step !== 'open' || offline) return;
    setStep('sending');
    setFailure(null);
    try {
      await reportWrong(id, occurrence, text);
      setStep('noted');
    } catch (error) {
      setFailure(describeError(error).message);
      setStep('open');
    }
  }

  if (step === 'closed') {
    return (
      <button
        type="button"
        onClick={() => setStep('open')}
        className="self-start rounded text-sm text-slate-600 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:text-slate-400"
      >
        Something's wrong
      </button>
    );
  }
  if (!isOpen) {
    return (
      <p role="status" className="text-sm font-medium">
        Noted
      </p>
    );
  }
  return (
    <form onSubmit={(event) => void send(event)} className="flex flex-col gap-2">
      <label htmlFor={inputId} className="text-sm font-medium">
        What's wrong with it? <span className="font-normal">You can leave this empty.</span>
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          ref={input}
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
          className={inputClass}
        />
        <button
          type="submit"
          disabled={step === 'sending' || offline}
          className={`${quietButton} ${neutralTone} shrink-0`}
        >
          Send
        </button>
      </div>
      {(offline || failure !== null) && (
        <p role="alert" className="text-sm text-amber-800 dark:text-amber-300">
          {offline ? "You're offline. Sending needs a connection." : `Couldn't send it. ${failure}`}
        </p>
      )}
    </form>
  );
}
