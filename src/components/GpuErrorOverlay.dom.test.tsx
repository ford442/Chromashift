import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GpuErrorOverlay } from './GpuErrorOverlay';
import { Notices } from './Notices';
import type { GpuRuntimeError } from '../engine/gpu/gpuErrors';
import { isFatalGpuError } from '../engine/gpu/gpuErrors';

const noAdapter: GpuRuntimeError = {
  kind: 'bootstrap',
  message: 'WebGPU is required and failed to initialize.',
  detail: 'No GPUAdapter',
  recoverable: false,
};
const deviceLost: GpuRuntimeError = {
  kind: 'device-lost',
  message: 'GPU device lost — rendering has stopped.',
  recoverable: true,
};
const pipeline: GpuRuntimeError = {
  kind: 'pipeline',
  message: '[WebGPU:tracer view] A shader failed to compile',
  detail: 'error: unknown identifier',
  recoverable: false,
};

describe('isFatalGpuError', () => {
  it('is true for everything that stops rendering, false for a refused pipeline and for no error', () => {
    expect(isFatalGpuError(noAdapter)).toBe(true);
    expect(isFatalGpuError(deviceLost)).toBe(true);
    expect(isFatalGpuError(pipeline)).toBe(false);
    expect(isFatalGpuError(null)).toBe(false);
  });
});

describe('GpuErrorOverlay (#270)', () => {
  it('is a modal alertdialog named by the message, with focus moved into it', () => {
    render(<GpuErrorOverlay error={noAdapter} onRetryGpu={() => {}} isGpuRetrying={false} />);
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('data-testid')).toBe('gpu-error');
    expect(dialog.getAttribute('data-kind')).toBe('bootstrap');
    expect(screen.getByRole('alertdialog', { name: /WebGPU is required and failed to initialize/ })).toBe(dialog);
    expect(document.activeElement).toBe(dialog);
  });

  it('offers Reload and the WebGL diagnostic session, but Retry only when the error is recoverable', () => {
    const { rerender } = render(<GpuErrorOverlay error={noAdapter} onRetryGpu={() => {}} isGpuRetrying={false} />);
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open WebGL diagnostic session' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry GPU' })).toBeNull();

    const onRetry = vi.fn();
    rerender(<GpuErrorOverlay error={deviceLost} onRetryGpu={onRetry} isGpuRetrying={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry GPU' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(<GpuErrorOverlay error={deviceLost} onRetryGpu={onRetry} isGpuRetrying />);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Retrying…' }).disabled).toBe(true);
  });
});

describe('Notices (#270)', () => {
  const idle = {
    webgl2Active: false,
    pipelineError: null,
    onDismissPipelineError: () => {},
    sourceNotice: null,
    onDismissSourceNotice: () => {},
    hidden: false,
  };

  it('renders an empty row — no children, no height — when there is nothing to say', () => {
    const { container } = render(<Notices {...idle} />);
    expect(container.firstElementChild?.childElementCount).toBe(0);
  });

  it('shows a refused pipeline as a dismissible alert, not a modal', () => {
    const onDismiss = vi.fn();
    render(<Notices {...idle} pipelineError={pipeline} onDismissPipelineError={onDismiss} />);
    const alert = screen.getByRole('alert');
    expect(alert.getAttribute('data-testid')).toBe('gpu-error');
    expect(alert.getAttribute('data-kind')).toBe('pipeline');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(alert.textContent).toMatch(/the rest of the session is unaffected/);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('shows why an image or drop could not be used, with Dismiss', () => {
    const onDismiss = vi.fn();
    render(<Notices {...idle} sourceNotice="“notes.txt” could not be read as an image." onDismissSourceNotice={onDismiss} />);
    expect(screen.getByRole('alert').textContent).toMatch(/notes\.txt/);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('keeps the WebGL2 banner (status) and hides the row behind an open drawer', () => {
    const { container } = render(<Notices {...idle} webgl2Active hidden />);
    expect(screen.getByTestId('webgl2-banner').getAttribute('role')).toBe('status');
    expect(container.firstElementChild?.className).toMatch(/max-sm:invisible/);
  });
});
