import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Button } from '@astryxdesign/core/Button';
import { cn } from '../../utils/cn';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'default' | 'sheet' | 'drawer';
  hideClose?: boolean;
  className?: string;
  footer?: React.ReactNode;
}

const sizeStyles = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

const EdgeModal = Object.assign(React.memo(function EdgeModal({
  open, onClose, title, description, children, size = 'md',
  variant = 'default', hideClose = false, className, footer,
}: ModalProps) {
  const { t } = useTranslation();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement;
      setVisible(true);
      document.body.style.overflow = 'hidden';
      requestAnimationFrame(() => panelRef.current?.focus());
    } else {
      document.body.style.overflow = '';
      const timer = setTimeout(() => setVisible(false), 200);
      previousFocusRef.current?.focus();
      return () => clearTimeout(timer);
    }
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget && !hideClose) onClose();
  };

  useEffect(() => {
    if (!open || !panelRef.current) return;
    const panel = panelRef.current;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { if (!hideClose) onClose(); return; }
      if (e.key !== 'Tab') return;
      const focusable = panel.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, hideClose]);

  if (!open && !visible) return null;

  const isSheet = variant === 'sheet';
  const isDrawer = variant === 'drawer';

  return (
    <div
      className={cn(
        'fixed inset-0 z-[var(--z-modal)] flex',
        isSheet ? 'justify-end' : isDrawer ? 'items-end justify-center' : 'items-center justify-center',
        isDrawer ? 'p-0' : 'p-4 sm:p-6',
      )}
      onClick={handleBackdropClick}
      role="presentation"
    >
      <div
        className={cn(
          'pointer-events-none absolute inset-0 transition-all duration-200',
          open ? 'bg-black/40' : 'bg-black/0',
        )}
        aria-hidden="true"
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          'pos-dialog-frame relative bg-bg-surface shadow-dialog',
          'transition-all duration-200',
          open ? 'opacity-100 scale-100' : 'opacity-0 scale-95',
          isSheet
            ? cn('fixed right-0 top-0 bottom-0 w-full max-w-md rounded-l-lg', open ? 'translate-x-0' : 'translate-x-4')
            : isDrawer
              ? cn('fixed bottom-0 left-0 right-0 rounded-t-lg', open ? 'translate-y-0' : 'translate-y-4')
              : cn('rounded-lg w-full', sizeStyles[size], open ? 'translate-y-0' : 'translate-y-4'),
          className,
        )}
      >
        {(title || description || !hideClose) && (
          <div className="pos-dialog-heading">
            <div className="min-w-0 flex-1">
              {title && <h2 className="text-lg font-semibold">{title}</h2>}
              {description && <p className="text-sm text-text-secondary mt-0.5">{description}</p>}
            </div>
            {!hideClose && (
              <button
                type="button"
                onClick={onClose}
                className="pos-dialog-close"
                aria-label={t('common.close')}
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        )}

        <div className="pos-dialog-content">
          {children}
        </div>

        {footer && (
          <div className="pos-dialog-footer">{footer}</div>
        )}
      </div>
    </div>
  );
}), { displayName: 'Modal' });

function Modal({ variant = 'default', ...props }: ModalProps) {
  return variant === 'default' ? <StandardModal {...props} /> : <EdgeModal {...props} variant={variant} />;
}

function StandardModal({ open, onClose, title, description, children, size = 'md', hideClose, className, footer }: ModalProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const descriptionId = useId();
  const widths = { sm: '24rem', md: '32rem', lg: '42rem', xl: '56rem' };
  return (
    <Dialog
      isOpen={open}
      onOpenChange={next => { if (!next && !hideClose) onClose(); }}
      purpose={hideClose ? 'required' : 'form'}
      width={'min(' + widths[size] + ', calc(100vw - 1.5rem))'}
      maxHeight="var(--pos-dialog-max-height)"
      padding={0}
      aria-labelledby={title ? titleId : undefined}
      aria-describedby={description ? descriptionId : undefined}
      className={cn('pos-dialog', className)}
    >
      <div className="pos-dialog-frame">
        {(title || description || !hideClose) && (
          <div className="pos-dialog-heading">
            <div className="min-w-0">
              {title && <h2 id={titleId} className="text-lg font-semibold">{title}</h2>}
              {description && <p id={descriptionId} className="mt-1 text-sm text-text-secondary">{description}</p>}
            </div>
            {!hideClose && <Button label={t('common.close')} icon={<X size={18} />} isIconOnly variant="ghost" className="pos-dialog-close" onClick={onClose} />}
          </div>
        )}
        <div className="pos-dialog-content" tabIndex={0}>{children}</div>
        {footer && <div className="pos-dialog-footer">{footer}</div>}
      </div>
    </Dialog>
  );
}

function ModalSteps({ current, steps }: { current: number; steps: string[] }) {
  return (
    <div className="flex items-center gap-2 mb-6">
      {steps.map((step, i) => (
        <React.Fragment key={i}>
          <div className={cn(
            'flex items-center gap-2',
            i <= current ? 'text-text-primary' : 'text-text-disabled',
          )}>
            <span className={cn(
              'size-6 rounded-full flex items-center justify-center text-[10px] font-bold transition-all',
              i === current
                ? 'bg-action-primary text-[var(--bg-surface)]'
                : i < current
                  ? 'bg-success-bg text-success border border-success/20'
                  : 'bg-bg-inset border border-border-subtle',
            )}>
              {i < current ? '\u2713' : i + 1}
            </span>
            <span className={cn(
              'text-xs font-medium hidden sm:inline',
              i === current ? 'font-semibold' : '',
            )}>
              {step}
            </span>
          </div>
          {i < steps.length - 1 && (
            <div className={cn(
              'flex-1 h-px min-w-[24px]',
              i < current ? 'bg-success/40' : 'bg-border-subtle',
            )} />
          )}
        </React.Fragment>
      ))}
    </div>
  );
}

const ModalWithSteps = Modal as typeof Modal & { Steps: typeof ModalSteps };
ModalWithSteps.Steps = ModalSteps;

export { ModalWithSteps as Modal };
export type { ModalProps };
