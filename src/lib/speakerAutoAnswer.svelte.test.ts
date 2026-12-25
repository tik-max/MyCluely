// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../stores/app.svelte';
import AnswerDeck from '../windows/AnswerDeck.svelte';
import SettingsDrawer from '../windows/SettingsDrawer.svelte';
import type { AppSettings, TranscriptLine } from './types';

function finalLine(id: string, speaker: TranscriptLine['speaker'], text: string): TranscriptLine {
  return { id, speaker, text, timestamp: 1, isFinal: true };
}

function mountDeck(autoAnswerSpeaker: boolean, audioSourceMode: AppSettings['audioSourceMode']) {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const onSolveTranscript = vi.fn();
  const props = $state({
    settings: {
      ...structuredClone(defaultSettings),
      audioSourceMode,
      autoAnswerSpeaker,
    } as AppSettings,
    entries: [],
    activeIndex: 0,
    liveTranscript: null as TranscriptLine | null,
    listening: true,
    onChangeIndex: vi.fn(),
    onSubmitFollowUp: vi.fn(),
    onSolveTranscript,
    onCopyText: vi.fn(),
    onAutoTypeText: vi.fn(),
    onClearHistory: vi.fn(),
    onClose: vi.fn(),
    onInputFocusChange: vi.fn(),
  });
  const instance = mount(AnswerDeck, { target, props });
  flushSync();
  return {
    target,
    props,
    onSolveTranscript,
    cleanup: () => {
      unmount(instance);
      target.remove();
    },
  };
}

describe('Auto-Answer Speaker Audio', () => {
  it('answers a new final speaker line only while loopback-only listening is on', () => {
    const { props, onSolveTranscript, cleanup } = mountDeck(true, 'loopback');

    props.liveTranscript = {
      id: 'live-1',
      speaker: 'interviewer',
      text: 'Explain a hash map',
      timestamp: 1,
      isFinal: false,
    };
    flushSync();
    expect(onSolveTranscript).not.toHaveBeenCalled();

    props.liveTranscript = finalLine('turn-1', 'interviewer', ' Explain a hash map. ');
    flushSync();
    expect(onSolveTranscript).toHaveBeenCalledTimes(1);
    expect(onSolveTranscript).toHaveBeenLastCalledWith('Explain a hash map.');

    // Changing the setting must not send the same caption again.
    props.settings = { ...props.settings, autoAnswerSpeaker: false };
    flushSync();
    props.settings = { ...props.settings, autoAnswerSpeaker: true };
    flushSync();
    expect(onSolveTranscript).toHaveBeenCalledTimes(1);

    // Microphone lines never auto-answer.
    props.liveTranscript = finalLine('turn-2', 'you', 'My own answer');
    flushSync();
    expect(onSolveTranscript).toHaveBeenCalledTimes(1);

    // Both / microphone modes must not auto-answer speaker audio.
    props.settings = { ...props.settings, audioSourceMode: 'dual' };
    props.liveTranscript = finalLine('turn-3', 'interviewer', 'Question in dual mode');
    flushSync();
    expect(onSolveTranscript).toHaveBeenCalledTimes(1);

    // Sentences drained after Stop must not auto-answer.
    props.settings = { ...props.settings, audioSourceMode: 'loopback' };
    props.listening = false;
    props.liveTranscript = finalLine('turn-4', 'interviewer', 'Drained sentence');
    flushSync();
    expect(onSolveTranscript).toHaveBeenCalledTimes(1);

    // With the option off, the Answer button remains the way to send.
    props.listening = true;
    props.settings = { ...props.settings, autoAnswerSpeaker: false };
    props.liveTranscript = finalLine('turn-5', 'interviewer', 'Option off sentence');
    flushSync();
    expect(onSolveTranscript).toHaveBeenCalledTimes(1);

    cleanup();
  });

  it('does not auto-answer while AI is not ready', () => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    const onSolveTranscript = vi.fn();
    const props = $state({
      settings: {
        ...structuredClone(defaultSettings),
        audioSourceMode: 'loopback',
        autoAnswerSpeaker: true,
      } as AppSettings,
      entries: [],
      activeIndex: 0,
      liveTranscript: null as TranscriptLine | null,
      listening: true,
      aiBlockedReason: 'Add an AI provider key in Settings -> AI Models.',
      onChangeIndex: vi.fn(),
      onSubmitFollowUp: vi.fn(),
      onSolveTranscript,
      onCopyText: vi.fn(),
      onAutoTypeText: vi.fn(),
      onClearHistory: vi.fn(),
      onClose: vi.fn(),
      onInputFocusChange: vi.fn(),
    });
    const instance = mount(AnswerDeck, { target, props });
    flushSync();

    props.liveTranscript = finalLine('turn-1', 'interviewer', 'Unanswered question');
    flushSync();
    expect(onSolveTranscript).not.toHaveBeenCalled();

    unmount(instance);
    target.remove();
  });

  it('is disabled unless Computer Speaker Only mode is selected, then saves the toggle', () => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    const onSave = vi.fn();
    const instance = mount(SettingsDrawer, {
      target,
      props: {
        settings: structuredClone(defaultSettings),
        stealth: { captureExcluded: true, nonActivating: true, layeredStripped: true, summary: 'ok' },
        apiKeysConfigured: {},
        whisperModels: [],
        downloadProgress: null,
        profile: { resumeSummary: '', targetRole: '', jobDescription: '' },
        onSave,
        onSaveKey: vi.fn(),
        onDownloadWhisper: vi.fn(),
        onSaveProfile: vi.fn(),
        onClose: vi.fn(),
        onQuit: vi.fn(),
      },
    });
    flushSync();
    const click = (label: string) => {
      const button = Array.from(target.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label)
      );
      expect(button, label).toBeDefined();
      button!.click();
      flushSync();
    };
    const checkbox = () =>
      target.querySelector('input[aria-label="Auto-Answer Speaker Audio"]') as HTMLInputElement;
    const lastSaved = () => onSave.mock.lastCall?.[0] as AppSettings;

    click('Audio & Whisper');
    expect(checkbox()).not.toBeNull();
    expect(checkbox().disabled).toBe(true);

    click('Both (You + Speaker Audio)');
    click('Computer Speaker Only');
    expect(checkbox().disabled).toBe(false);

    checkbox().checked = true;
    checkbox().dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(lastSaved().autoAnswerSpeaker).toBe(true);
    expect(lastSaved().audioSourceMode).toBe('loopback');

    unmount(instance);
    target.remove();
  });
});
