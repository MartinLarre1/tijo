// Datos de idioma (español e inglés) para segmentar y puntuar: palabras vacías, muletillas, arranques que
// delatan "empieza a media idea", ganchos, cierres y referencias a lo dicho antes.
// Todo se compara "plegado": minúsculas y sin tildes (ver `fold`), así "¿Cómo?" y "como" coinciden.

export type Lang = 'es' | 'en' | 'und';

/** Minúsculas, sin tildes ni diéresis, con el apóstrofo tipográfico normalizado. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘]/g, "'")
    .toLowerCase();
}

/** Palabra sin puntuación a los lados y plegada: "¿Cómo?" -> "como". */
export function bare(word: string): string {
  return fold(word).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

const set = (words: string) => new Set(words.split(/\s+/).filter(Boolean));

const STOP: Record<'es' | 'en', Set<string>> = {
  es: set(`de la que el en y a los del se las por un para con no una su al lo como mas pero sus le ya o este
    si porque esta entre cuando muy sin sobre tambien me hasta hay donde quien desde todo nos durante todos uno
    les ni contra otros ese eso ante ellos e esto mi antes algunos unos yo otro otras otra tanto esa estos
    mucho nada muchos cual poco ella estar estas algunas algo nosotros mis tu te ti tus ellas es son fue era
    eres soy somos ser ha han he hemos hacer tiene tienen tengo ahora asi aqui alli`),
  en: set(`the be to of and a in that have i it for not on with he as you do at this but his by from they we
    say her she or an will my one all would there their what so up out if about who get which go me when make
    can like time no just him know take people into year your good some could them see other than then now
    look only come its over think also back after use two how our work first well way even new want because
    any these give day most us is are was were been has had does did am`),
};

export function isStopword(lang: Lang, word: string): boolean {
  const w = bare(word);
  if (lang === 'es') return STOP.es.has(w);
  if (lang === 'en') return STOP.en.has(w);
  return STOP.es.has(w) || STOP.en.has(w);
}

/** Palabra con contenido: no es vacía y tiene al menos 3 letras (o es un número). */
export function isContentWord(lang: Lang, word: string): boolean {
  const w = bare(word);
  if (/\d/.test(w)) return true;
  return w.length >= 3 && !isStopword(lang, w);
}

export function detectLanguage(text: string): Lang {
  const tokens =
    fold(text)
      .match(/[\p{L}']+/gu)
      ?.slice(0, 600) ?? [];
  let es = 0;
  let en = 0;
  for (const token of tokens) {
    if (STOP.es.has(token)) es += 1;
    if (STOP.en.has(token)) en += 1;
  }
  if (es + en < 8) return 'und';
  if (es > en * 1.3) return 'es';
  if (en > es * 1.3) return 'en';
  return 'und';
}

// ---------- Arranques y finales ----------

const STARTERS: Record<'es' | 'en', Set<string>> = {
  es: set(`y e o u pero entonces porque pues asi ademas tambien ni aunque sino que ya eso esto ello ese esa esos
    esas aquello ella ellos ellas lo le les se luego despues`),
  en: set(`and but so or because then also which that it this these those he she they them his her their its
    however yet nor plus`),
};
const MULTI_STARTERS = [
  'por eso',
  'por lo tanto',
  'es decir',
  'o sea',
  'sin embargo',
  'desde entonces',
  'in fact',
  'that is',
  'since then',
];

/** ¿La oración empieza a media idea (conjunción, pronombre sin antecedente...)? Recibe las primeras palabras. */
export function startsMidIdea(lang: Lang, firstWords: readonly string[]): boolean {
  const first = bare(firstWords[0] ?? '');
  if (first === '') return false;
  const two = `${first} ${bare(firstWords[1] ?? '')}`;
  if (MULTI_STARTERS.includes(two)) return true;
  if (lang === 'es') return STARTERS.es.has(first);
  if (lang === 'en') return STARTERS.en.has(first);
  return STARTERS.es.has(first) || STARTERS.en.has(first);
}

const CUT_ENDERS: Record<'es' | 'en', Set<string>> = {
  es: set(`y o pero que de del en a con por para sin sobre como si ni un una el la los las mi tu su se lo al entre
    hacia desde hasta porque cuando donde`),
  en: set(
    `and or but of to in on at for with the a an that which because if as by from my your his her their`,
  ),
};

/** ¿Termina cortada? Sin puntuación final, o en una palabra que pide continuación (preposición, conjunción). */
export function endsCut(lang: Lang, lastWord: string, hasTerminalPunctuation: boolean): boolean {
  if (!hasTerminalPunctuation) return true;
  const w = bare(lastWord);
  if (lang === 'es') return CUT_ENDERS.es.has(w);
  if (lang === 'en') return CUT_ENDERS.en.has(w);
  return CUT_ENDERS.es.has(w) || CUT_ENDERS.en.has(w);
}

// ---------- Patrones (sobre texto plegado) ----------

const QUESTION_WORDS =
  set(`que como por cuando donde cual cuales quien quienes cuanto cuanta cuantos cuantas what
  how why when where which who whose`);

// Whisper a veces omite los signos. Aquí NO se pliegan las tildes: es lo único que separa "cómo" de "como" y
// "por qué" de "porque". "Qué" solo cuenta seguido de ciertos verbos, para no tomar "Qué bueno" como pregunta.
const UNSIGNED_QUESTION =
  /^(?:(?:y|pero|entonces|bueno)[,\s]+)?(?:(?:para|por) qué|cómo|cuál(?:es)?|cuánt[oa]s?|dónde|cuándo|quién(?:es)?|qué (?:es|son|significa|sirve|hace|pasa|tan))(?![\p{L}])/u;

/** ¿Es una pregunta? Por los signos, o (sin ellos) porque arranca con un interrogativo con tilde. */
export function isQuestion(sentenceText: string): boolean {
  const t = sentenceText.trim();
  if (/\?["')»\]]*$/.test(t) || t.startsWith('¿')) return true;
  if (QUESTION_WORDS.has(bare(t.split(/\s+/)[0] ?? '')) && /\?/.test(t)) return true;
  // Una exclamación ("¡Cómo...!") o algo de dos palabras ("Cómo no.") no cuentan.
  if (/!["')»\]]*$/.test(t) || t.split(/\s+/).length < 3) return false;
  return UNSIGNED_QUESTION.test(t.normalize('NFC').toLowerCase());
}

// Sobre texto plegado. Separado de STARTERS a propósito: esos descuentan puntaje en cualquier clip.
const ANSWER_OPENER = /^(?:(?:y|pues|bueno|entonces)[,\s]+)?(?:en cual|basicamente|eso es)\b/;

/** ¿La oración arranca respondiendo algo que se preguntó o planteó antes ("Básicamente...", "Eso es...")? */
export const startsLikeAnswer = (sentenceText: string): boolean =>
  ANSWER_OPENER.test(fold(sentenceText).replace(/^[^\p{L}]+/u, ''));

// Sin plegar y sin "¿" delante: "¿En cuál...?" es una pregunta completa; "En cual..." cuelga de lo anterior.
const RELATIVE_OPENER =
  /^(?:(?:y|pues|bueno|entonces)[,\s]+)?(?:(?:en|de|por|con|a|para) (?:(?:el|la|lo|los|las) )?|(?:el|la|lo|los|las|del|al) )cual(?:es)?(?![\p{L}])/u;

/** ¿Arranca con un relativo ("En cual...", "Lo cual...") que sin la frase anterior no se entiende? */
export const startsWithRelative = (sentenceText: string): boolean =>
  RELATIVE_OPENER.test(sentenceText.trim().normalize('NFC').toLowerCase());

type Patterns = Record<'es' | 'en', RegExp[]>;

const HOOKS: Patterns = {
  es: [
    /\bel error mas (comun|grande|frecuente|serio)\b/,
    /\bnadie (te )?(dice|cuenta|habla|explica)\b/,
    /\blo que nadie\b/,
    /\bla verdad\b/,
    /\bel secreto\b/,
    /\bun mito\b/,
    /\bdeja de\b/,
    /\bmucha gente\b/,
    /\bla mayoria de (la gente|las personas)\b/,
    /\bte voy a (contar|decir|mostrar|explicar)\b/,
    /\bcuidado\b/,
    /\bno es lo que\b/,
    /\bsabes (cual|que|por que|como)\b/,
    /\bsabias que\b/,
    /\bimagina\b/,
  ],
  en: [
    /\bthe (biggest|most common) mistake\b/,
    /\bnobody (tells|talks|explains)\b/,
    /\bthe truth\b/,
    /\bthe secret\b/,
    /\ba myth\b/,
    /\bstop\b/,
    /\bmost people\b/,
    /\bi('m| am) going to (tell|show|explain)\b/,
    /\bdid you know\b/,
    /\bimagine\b/,
  ],
};

// Señales débiles: aparecen en frases que no son ganchos ("graba siempre en un cuarto..."). Suman poco y
// nunca generan una razón por sí solas.
const WEAK_HOOKS: Patterns = {
  es: [/\bnunca\b/, /\bsiempre\b/],
  en: [/\bnever\b/, /\balways\b/],
};

const CLOSINGS: Patterns = {
  es: [
    /\ben resumen\b/,
    /\ben conclusion\b/,
    /\bla clave (es|esta)\b/,
    /\bpor eso\b/,
    /\basi que\b/,
    /\blo (mas )?importante\b/,
    /\bal final\b/,
    /\brecuerda\b/,
    /\ben definitiva\b/,
    /\bese es el\b/,
    /\bmenos .{1,30}, mas\b/,
  ],
  en: [
    /\bin short\b/,
    /\bthe key is\b/,
    /\bthat('s| is) why\b/,
    /\bso remember\b/,
    /\bbottom line\b/,
    /\bin the end\b/,
    /\bthe takeaway\b/,
    /\bat the end of the day\b/,
  ],
};

const BACKREFS: Patterns = {
  es: [
    /\bcomo (te )?(decia|dije|comente|mencione|vimos|hablamos|dijimos)\b/,
    /\blo que (dije|comente|mencione) (antes|arriba)\b/,
    /\banteriormente\b/,
    /\bhace un rato\b/,
    /\bel (video|punto|tema) anterior\b/,
  ],
  en: [
    /\bas i (said|mentioned)\b/,
    /\blike i (said|mentioned)\b/,
    /\bearlier\b/,
    /\bas we (saw|discussed)\b/,
    /\bpreviously\b/,
  ],
};

const FILLERS: Patterns = {
  es: [/\b(eh+|em+|mm+|hmm+)\b/g, /\bo sea\b/g, /\bcomo que\b/g, /\beste,/g],
  en: [
    /\b(um+|uh+|er+|erm+|hmm+)\b/g,
    /\byou know\b/g,
    /\bi mean\b/g,
    /\bkind of\b/g,
    /\bsort of\b/g,
    /\blike,/g,
  ],
};

function pick(patterns: Patterns, lang: Lang): RegExp[] {
  if (lang === 'es') return patterns.es;
  if (lang === 'en') return patterns.en;
  return [...patterns.es, ...patterns.en];
}

const matchesAny = (patterns: RegExp[], text: string) =>
  patterns.some((p) => new RegExp(p.source).test(fold(text)));

/** Frase "gancho": afirmación fuerte, contraste o promesa ("el error más común", "nadie te dice"...). */
export const isHookPhrase = (lang: Lang, text: string) => matchesAny(pick(HOOKS, lang), text);

export const isWeakHookPhrase = (lang: Lang, text: string) =>
  matchesAny(pick(WEAK_HOOKS, lang), text);

const ORDINALS = set('primero segundo tercero cuarto quinto first second third fourth');

/** ¿La oración empieza con un ordinal ("Primero, ...", "Segundo, ...")? Es un paso de una lista, no una idea suelta. */
export const startsWithOrdinal = (sentenceText: string): boolean =>
  ORDINALS.has(bare(sentenceText.split(/\s+/)[0] ?? ''));

/** Frase de cierre o conclusión ("en resumen", "la clave es", "por eso"...). */
export const isClosingPhrase = (lang: Lang, text: string) => matchesAny(pick(CLOSINGS, lang), text);

/** Cuántas referencias a "lo que dije antes" hay: el clip depende de contexto que no está en él. */
export function countBackReferences(lang: Lang, text: string): number {
  const folded = fold(text);
  return pick(BACKREFS, lang).filter((p) => new RegExp(p.source).test(folded)).length;
}

/** Muletillas ("eh", "o sea", "como que"...) en un texto. */
export function countFillers(lang: Lang, text: string): number {
  const folded = fold(text);
  return pick(FILLERS, lang).reduce(
    (sum, p) => sum + (folded.match(new RegExp(p.source, 'g'))?.length ?? 0),
    0,
  );
}

// Sin "un/una/uno/one": son artículos o pronombres ("un micrófono", "one of them") y no una cifra.
const NUMBER_WORDS = set(`dos tres cuatro cinco seis siete ocho nueve diez veinte treinta cuarenta
  cincuenta sesenta setenta ochenta noventa cien mil millon millones two three four five six seven eight
  nine ten twenty thirty forty fifty hundred thousand million`);

/** Cuántas cifras concretas hay: dígitos o números escritos con letras. */
export function countNumbers(text: string): number {
  return (
    (text.match(/\d[\d.,]*/g)?.length ?? 0) +
    text.split(/\s+/).filter((w) => NUMBER_WORDS.has(bare(w))).length
  );
}
