import { ArrowLeft, ArrowRight, Check, Download, ExternalLink, Globe, Monitor } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AppHeader } from '../components/layout/AppHeader';
import { useUserStore } from '../store/userStore';

const VERSION = import.meta.env.POS_RELEASE_VERSION;
const RELEASES = 'https://github.com/Alejandroperezitsur/Punto-de-Venta/releases';
const RELEASE_URL = `${RELEASES}/tag/v${VERSION}`;
const INSTALLER_URL = `${RELEASES}/download/v${VERSION}/POS-Pro-Setup-x64.exe`;

export default function DownloadView() {
  const { t } = useTranslation();
  const signedIn = useUserStore(state => Boolean(state.token));
  const backTo = signedIn ? '/ventas' : '/login';

  const content = (
    <div className="mx-auto grid max-w-5xl gap-7 px-1 py-2 sm:gap-9 sm:px-4 sm:py-5 lg:py-8">
      <header className="space-y-3">
        <Link to={backTo} className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-text-secondary transition-colors hover:bg-bg-surface-hover hover:text-text-primary">
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t(signedIn ? 'download.backToSales' : 'download.backToLogin')}
        </Link>
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t('download.title')}</h1>
          <p className="max-w-lg text-sm leading-relaxed text-text-secondary sm:text-base">{t('download.description')}</p>
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-[1.25fr_1fr] md:gap-5">
        <section className="flex flex-col gap-6 rounded-2xl border border-border-default bg-bg-surface p-5 sm:p-7">
          <div className="grid gap-3">
            <Monitor className="size-6 text-text-secondary" aria-hidden="true" />
            <h2 className="text-xl font-semibold tracking-tight">{t('download.desktop')}</h2>
            <p className="text-sm leading-relaxed text-text-secondary">{t('download.desktopDesc')}</p>
            <ul className="grid gap-2 pt-1 text-sm text-text-secondary">
              {['offlineFirst', 'noServer', 'installerWizard'].map(feature => (
                <li key={feature} className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-success-text" aria-hidden="true" />
                  {t(`download.${feature}`)}
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-auto grid justify-items-start gap-2">
            <a href={INSTALLER_URL} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-action-primary px-4 py-3 text-center text-sm font-semibold text-action-primary-text transition-colors hover:bg-action-primary-hover sm:w-auto">
              <Download className="size-4 shrink-0" aria-hidden="true" />
              {t('download.downloadWindows')}
            </a>
            <p className="text-sm text-text-secondary">{t('download.versionInfo', { version: VERSION })}</p>
            <a href={RELEASE_URL} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-2 rounded text-sm font-medium text-text-primary underline decoration-border-strong underline-offset-4 hover:decoration-current">
              {t('download.releaseNotes')}
              <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </section>

        <section className="flex flex-col items-start gap-4 rounded-2xl border border-border-default bg-bg-surface p-5 sm:p-7">
          <Globe className="size-6 text-text-secondary" aria-hidden="true" />
          <h2 className="text-xl font-semibold tracking-tight">{t('download.web')}</h2>
          <p className="text-sm leading-relaxed text-text-secondary">{t('download.webDesc')}</p>
          {!signedIn && <Link to="/login" className="mt-auto inline-flex min-h-12 items-center gap-2 rounded-lg border border-border-default px-4 py-2.5 text-sm font-semibold text-text-primary transition-colors hover:bg-bg-surface-hover">
            {t('download.openBrowser')}
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </Link>}
        </section>
      </div>

      <div className="grid gap-6 border-t border-border-default pt-6 md:grid-cols-[1.25fr_1fr] md:gap-8">
        <section className="space-y-3 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-semibold">{t('download.firstSetup')}</h2>
          <p>{t('download.ownerSetup')}</p>
          <p>{t('download.legacyInstall')}</p>
          <p>{t('download.signature')}</p>
        </section>
        <section className="space-y-3 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-semibold">{t('download.systemRequirements')}</h2>
          <ul className="ml-4 list-disc space-y-1">
            <li>{t('download.winRequirements')}</li>
            <li>{t('download.winRam')}</li>
            <li>{t('download.winDisk')}</li>
          </ul>
        </section>
      </div>
    </div>
  );

  if (signedIn) return content;

  return (
    <>
      <AppHeader publicPage />
      <main className="px-4 py-3 sm:px-6 sm:py-5">{content}</main>
    </>
  );
}
