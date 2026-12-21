import { Fragment } from 'react';
import { Link } from 'react-router';
import { parseRichText } from '@/core/rich-text';
import { useT } from '@/i18n/use-t';

/** Pinta un texto de i18n con enlaces `[texto](url)`. Los externos se abren en otra pestaña. */
export function RichText({ text }: { text: string }) {
  const t = useT();
  return (
    <>
      {parseRichText(text).map((part, index) => {
        if (part.type === 'text') return <Fragment key={index}>{part.text}</Fragment>;
        if (part.href.startsWith('/')) {
          return (
            <Link key={index} to={part.href}>
              {part.text}
            </Link>
          );
        }
        return (
          <a key={index} href={part.href} target="_blank" rel="noopener noreferrer">
            {part.text}
            <span className="sr-only"> {t('common.opensInNewTab')}</span>
          </a>
        );
      })}
    </>
  );
}
