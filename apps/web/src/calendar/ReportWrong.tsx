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
  // Send again after a lost answer is the same report, unless its text was corrected: the
  // server never changes an event, so that's a new one.
  const report = useRef({ id: newId(), text: '' });
  const input = useRef<HTMLInputElement>(null);
  const noted = useRef<HTMLParagraphElement>(null);
  const inputId = useId();
  const offlineId = `${inputId}-offline`;
  // The focus goes to the box, and to "Noted" once the box is gone.
  useEffect(() => {
    if (step === 'open') input.current?.focus();
    if (step === 'noted') noted.current?.focus();
  }, [step]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step !== 'open' || offline) return;
    setStep('sending');
    setFailure(null);
    if (report.current.text !== text) report.current = { id: newId(), text };
    try {
      await reportWrong(report.current.id, occurrence, text);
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
  if (step === 'noted') {
    return (
      <p ref={noted} tabIndex={-1} className="text-sm font-medium outline-none">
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
          aria-describedby={offline ? offlineId : undefined}
          className={`${quietButton} ${neutralTone} shrink-0`}
        >
          Send
        </button>
      </div>
      {offline && (
        <p id={offlineId} className="text-sm text-amber-800 dark:text-amber-300">
          You're offline. Sending needs a connection.
        </p>
      )}
      {failure !== null && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          Couldn't send it. {failure}
        </p>
      )}
    </form>
  );
}
