/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { arrangeButtons, backButton, createDialogQueue } from './dialog-queue.ts';

describe('arrangeButtons', () => {
  it('adds a single OK when there are no buttons', () => {
    const l = arrangeButtons([], 'OK');
    assert.equal(l.direction, 'column');
    assert.deepEqual(l.buttons.map((b) => b.text), ['OK']);
  });

  it('puts Cancel on the left of two buttons', () => {
    const l = arrangeButtons(
      [
        { text: 'Delete', style: 'destructive' },
        { text: 'Cancel', style: 'cancel' },
      ],
      'OK',
    );
    assert.equal(l.direction, 'row');
    assert.deepEqual(l.buttons.map((b) => b.text), ['Cancel', 'Delete']);
  });

  it('stacks three buttons with Cancel at the bottom', () => {
    const l = arrangeButtons([{ text: 'Cancel', style: 'cancel' }, { text: 'A' }, { text: 'B' }], 'OK');
    assert.equal(l.direction, 'column');
    assert.deepEqual(l.buttons.map((b) => b.text), ['A', 'B', 'Cancel']);
  });
});

describe('backButton', () => {
  it('presses Cancel', () => {
    assert.equal(backButton([{ text: 'Go' }, { text: 'No', style: 'cancel' }])?.text, 'No');
  });
  it('presses the only button, or closes a button-less alert', () => {
    assert.equal(backButton([{ text: 'OK' }])?.text, 'OK');
    assert.deepEqual(backButton([]), {});
  });
  it('does nothing when there are several choices and no Cancel', () => {
    assert.equal(backButton([{ text: 'A' }, { text: 'B' }]), null);
  });
});

describe('createDialogQueue', () => {
  it('shows alerts one at a time in order', () => {
    const q = createDialogQueue();
    let calls = 0;
    q.subscribe(() => calls++);
    const a = q.push('First');
    q.push('Second', 'msg');
    assert.equal(q.current()?.title, 'First');
    q.dismiss(a);
    assert.equal(q.current()?.title, 'Second');
    assert.equal(q.current()?.message, 'msg');
    assert.equal(calls, 3);
  });

  it('ignores a dismiss for an unknown id', () => {
    const q = createDialogQueue();
    let calls = 0;
    q.subscribe(() => calls++);
    q.dismiss(42);
    assert.equal(calls, 0);
    assert.equal(q.current(), null);
  });
});
