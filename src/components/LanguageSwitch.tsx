import { englishSite, languageUrl } from '../lib/site-language'

export function LanguageSwitch({
  path = '/',
  suffix = '',
  showFlags = false,
}: {
  path?: string
  suffix?: string
  showFlags?: boolean
}) {
  if (showFlags) {
    return (
      <div className="sales-language" role="group" aria-label={englishSite ? 'Language' : 'Idioma'}>
        {[
          { code: 'pt-BR', english: false, label: 'PT', name: 'Português (Brasil)', flag: '🇧🇷' },
          { code: 'en', english: true, label: 'English', name: 'English', flag: '🇺🇸' },
        ].map(({ code, english, label, name, flag }) => (
          <a
            key={code}
            className="language-switch"
            href={languageUrl(path, english) + suffix}
            lang={code}
            hrefLang={code}
            aria-label={name}
            aria-current={english === englishSite ? 'page' : undefined}
          >
            <span aria-hidden="true">{flag}</span> {label}
          </a>
        ))}
      </div>
    )
  }

  return (
    <a
      className="language-switch"
      href={languageUrl(path, !englishSite) + suffix}
      lang={englishSite ? 'pt-BR' : 'en'}
      hrefLang={englishSite ? 'pt-BR' : 'en'}
      aria-label={englishSite ? 'Português (Brasil)' : 'English'}
    >
      {englishSite ? 'PT-BR' : 'English'}
    </a>
  )
}
