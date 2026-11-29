import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {Layout} from './Layout';
import {OnboardingModal} from './OnboardingModal';

afterEach(() => {
  cleanup();
});

describe('Layout & OnboardingModal accessibility', () => {
  it('exposes skip link, main landmark, and aria-current on the active nav tab', () => {
    const onSelectTab = vi.fn();
    render(
      <Layout
        activeTab="insights"
        onSelectTab={onSelectTab}
        locality="Gachibowli"
        onSelectLocality={vi.fn()}
        profile="general"
        onSelectProfile={vi.fn()}
        theme="light"
        onToggleTheme={vi.fn()}
        onOpenOnboarding={vi.fn()}
        onRefresh={vi.fn()}
      >
        <div>Workspace Content</div>
      </Layout>,
    );

    const skipLink = screen.getByRole('link', {name: 'Skip to main content'});
    expect(skipLink.getAttribute('href')).toBe('#main-content');

    const main = screen.getByRole('main');
    expect(main.getAttribute('id')).toBe('main-content');

    const activeButtons = screen
      .getAllByRole('button')
      .filter((btn) => btn.getAttribute('aria-current') === 'page');
    expect(activeButtons.length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', {name: 'AI Studio'}));
    expect(onSelectTab).toHaveBeenCalledWith('ai');
  });

  it('closes OnboardingModal on Escape key and reports aria-pressed on selection options', () => {
    const onClose = vi.fn();
    const onSave = vi.fn();
    render(
      <OnboardingModal
        open
        onClose={onClose}
        locality="Gachibowli"
        profile="runner"
        onSave={onSave}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    const gachibowliBtn = screen.getByRole('button', {name: 'Gachibowli'});
    expect(gachibowliBtn.getAttribute('aria-pressed')).toBe('true');

    fireEvent.keyDown(window, {key: 'Escape'});
    expect(onClose).toHaveBeenCalledOnce();
  });
});
