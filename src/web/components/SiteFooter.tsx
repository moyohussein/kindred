/**
 * Shared site footer. Rendered once per layout so every page picks it up:
 * `variant="landing"` for the marketing page, `variant="app"` inside the
 * dashboard shell (AppLayout). Keeping one component means the copy and
 * structure cannot drift between the two.
 */
interface SiteFooterProps {
  variant?: 'landing' | 'app'
}

export function SiteFooter({ variant = 'landing' }: SiteFooterProps) {
  return (
    <footer className={`site-footer${variant === 'app' ? ' site-footer-app' : ''}`}>
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <span className="brand-mark" aria-hidden="true">k.</span>
          <div>
            <p className="site-footer-name">kindred<span>.</span></p>
            <p className="site-footer-tagline">Open source, with direction.</p>
          </div>
        </div>

        <p className="site-footer-note">
          Read-only GitHub access. Kindred never posts or makes changes on your behalf.
        </p>

        <div className="site-footer-meta">
          {variant === 'landing' && (
            <>
              <span className="site-footer-built">
                <svg className="github-mark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.54v-1.9c-3.1.68-3.76-1.32-3.76-1.32-.5-1.3-1.24-1.65-1.24-1.65-1.01-.69.08-.68.08-.68 1.12.08 1.7 1.15 1.7 1.15 1 1.7 2.63 1.21 3.27.92.1-.72.39-1.21.71-1.49-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.06 1.15a10.63 10.63 0 0 1 5.57 0c2.12-1.45 3.06-1.15 3.06-1.15.61 1.54.23 2.68.11 2.96.72.78 1.15 1.78 1.15 3 0 4.29-2.61 5.23-5.1 5.51.4.35.76 1.02.76 2.06v3.06c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z" />
                </svg>
                Built for open source
              </span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>© {new Date().getFullYear()} Kindred</span>
        </div>
      </div>
    </footer>
  )
}
