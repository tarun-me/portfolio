import { Component, useEffect, useState } from 'react';
import { PORTFOLIO_CONFIG } from '../config/portfolio';
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  GitHubIcon,
  InstagramIcon,
  MailIcon,
} from './Icons';

const FALLBACK_CONTACT = {
  email: 'tarunjangir9413@gmail.com',
  github: 'https://github.com/Tarun-me',
  instagram: 'https://instagram.com/Tarun.me_',
};

/**
 * Error boundary isolating the Contact Modal so it can never crash the portfolio.
 */
export class ContactModalErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error('[ContactModal] Render error:', error);
  }

  componentDidUpdate(prevProps) {
    if (!prevProps.isOpen && this.props.isOpen && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      if (!this.props.isOpen) return null;
      return (
        <div
          role="dialog"
          aria-modal="true"
          style={{ backgroundColor: 'var(--modal-backdrop)' }}
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={this.props.onClose}
        >
          <div
            className="glass-surface w-full max-w-sm rounded-2xl p-6 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="font-display theme-text-primary text-base">
              Unable to open contact form.
            </p>
            <a
              href={`mailto:${FALLBACK_CONTACT.email}`}
              className="theme-text-accent mt-2 inline-block font-mono-cue text-xs underline"
            >
              {FALLBACK_CONTACT.email}
            </a>
            <button
              type="button"
              onClick={this.props.onClose}
              className="glass-btn mt-4 w-full rounded-lg px-4 py-2 font-mono-cue text-xs"
            >
              Close
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Frosted glass Contact Modal triggered by clicking the 3D LEGO companion
 * or Contact buttons. Adapts cleanly between Dark Mode and Light Mode.
 */
export default function ContactModal({ isOpen = false, onClose }) {
  const [copied, setCopied] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formState, setFormState] = useState({ name: '', email: '', message: '' });

  const contact = PORTFOLIO_CONFIG?.contact ?? FALLBACK_CONTACT;
  const emailAddress = contact.email || FALLBACK_CONTACT.email;
  const githubUrl = contact.github || FALLBACK_CONTACT.github;
  const instagramUrl = contact.instagram || FALLBACK_CONTACT.instagram;

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopyEmail = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(emailAddress);
      } else {
        const area = document.createElement('textarea');
        area.value = emailAddress;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setSubmitted(true);
    setTimeout(() => {
      setSubmitted(false);
      setFormState({ name: '', email: '', message: '' });
      onClose?.();
    }, 1200);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-modal-title"
      style={{ backgroundColor: 'var(--modal-backdrop)' }}
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md"
      onClick={() => onClose?.()}
    >
      <div
        className="glass-surface relative w-full max-w-md rounded-2xl p-6 sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4">
          <h2
            id="contact-modal-title"
            className="font-editorial section-heading-accent text-xl font-bold tracking-[0.12em] uppercase sm:text-2xl"
          >
            Contact
          </h2>

          <div className="flex items-center gap-2">
            <a
              href={githubUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="GitHub"
              title="GitHub"
              className="glass-icon-btn flex h-9 w-9 items-center justify-center rounded-lg"
            >
              <GitHubIcon className="h-4 w-4" />
            </a>

            <a
              href={instagramUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="Instagram"
              title="Instagram"
              className="glass-icon-btn flex h-9 w-9 items-center justify-center rounded-lg"
            >
              <InstagramIcon className="h-4 w-4" />
            </a>

            <a
              href={`mailto:${emailAddress}`}
              aria-label={`Email ${emailAddress}`}
              title={`Email ${emailAddress}`}
              className="glass-icon-btn flex h-9 w-9 items-center justify-center rounded-lg"
            >
              <MailIcon className="h-4 w-4" />
            </a>

            <button
              type="button"
              onClick={handleCopyEmail}
              aria-label={copied ? 'Email copied' : `Copy ${emailAddress}`}
              title={copied ? 'Copied' : `Copy ${emailAddress}`}
              className="glass-icon-btn flex h-9 w-9 items-center justify-center rounded-lg"
            >
              {copied ? (
                <CheckIcon className="h-4 w-4 text-emerald-500" />
              ) : (
                <CopyIcon className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onClose?.()}
              aria-label="Close contact modal"
              title="Close (Esc)"
              className="glass-icon-btn flex h-9 w-9 items-center justify-center rounded-lg"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div>
            <label
              htmlFor="contact-name"
              className="theme-text-muted block font-mono-cue text-xs"
            >
              Name
            </label>
            <input
              id="contact-name"
              type="text"
              required
              value={formState.name}
              onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
              placeholder="Your name"
              className="theme-input mt-1.5 w-full rounded-lg px-3.5 py-2.5 text-sm outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="contact-email"
              className="theme-text-muted block font-mono-cue text-xs"
            >
              Email
            </label>
            <input
              id="contact-email"
              type="email"
              required
              value={formState.email}
              onChange={(e) => setFormState((s) => ({ ...s, email: e.target.value }))}
              placeholder="you@domain.com"
              className="theme-input mt-1.5 w-full rounded-lg px-3.5 py-2.5 text-sm outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="contact-message"
              className="theme-text-muted block font-mono-cue text-xs"
            >
              Message
            </label>
            <textarea
              id="contact-message"
              rows={3}
              required
              value={formState.message}
              onChange={(e) => setFormState((s) => ({ ...s, message: e.target.value }))}
              placeholder="Message..."
              className="theme-input mt-1.5 w-full resize-none rounded-lg px-3.5 py-2.5 text-sm outline-none"
            />
          </div>

          <button
            type="submit"
            className="glass-btn-accent w-full rounded-lg px-4 py-2.5 font-mono-cue text-xs font-medium tracking-wider uppercase"
          >
            {submitted ? 'Sent' : 'Send'}
          </button>
        </form>
      </div>
    </div>
  );
}
