import { Button } from '@ui-sdk/react/button'

interface EmptyStateProps {
  onLanguageChange?: (lang: string) => void
  languages?: string[]
  activeLanguage?: string
}

export function EmptyState({ onLanguageChange, languages = [], activeLanguage = 'All' }: EmptyStateProps) {
  const isFiltered = activeLanguage !== 'All'

  return (
    <div className="empty-state">
      <span className="empty-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </span>
      <h2>{isFiltered ? `No ${activeLanguage} issues in this batch.` : 'You are all caught up.'}</h2>
      <p>
        {isFiltered
          ? 'Choose another language to keep exploring the recommendations in your feed.'
          : 'You have reviewed the current recommendations. Check your saved issues or refresh the feed later.'}
      </p>
      {onLanguageChange && isFiltered && (
        <Button className="empty-state-action" onClick={() => onLanguageChange('All')}>
          Show all languages
        </Button>
      )}
      {onLanguageChange && !isFiltered && languages.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {languages.filter((language) => language !== 'All').map((language) => (
            <Button
              key={language}
              className="empty-state-action"
              onClick={() => onLanguageChange(language)}
            >
              {language}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
