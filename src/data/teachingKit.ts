// A published chapter as teaching material: a slide deck for the teacher and
// flashcards for the class. Built at once from what publishing stored; one AI
// pass may then add a lesson hook, simpler bullet points and better word
// meanings, and is checked here before it is used. Shared by server, website
// and (through the API) the Android app.

export const TEACHING_KIT_VERSION = 1;

export type SlideKind = 'title' | 'bullets' | 'words' | 'text' | 'quiz' | 'activity';
export interface Slide {
  kind: SlideKind;
  title: string;
  bullets: string[];
  /** Speaker notes for the teacher. */
  note: string;
  /** Quiz slides: the right option, shown on request. */
  answer?: string;
}
export interface Flashcard {
  kind: 'word' | 'question';
  front: string;
  back: string;
  hint: string;
}
export interface TeachingKit {
  version: number;
  source: 'text' | 'ai';
  language: string;
  title: string;
  subtitle: string;
  slides: Slide[];
  flashcards: Flashcard[];
}

export interface KitReading {
  chapterTitle?: string;
  bookTitle?: string;
  grade?: string;
  subject?: string;
  language?: string;
  summary?: string;
  paragraphs?: string[];
  keyPoints?: string[];
  keyVocabulary?: { word?: string; meaning?: string; phonetic?: string }[];
  learningObjectives?: string[];
  discussionQuestions?: string[];
  comprehensionQuiz?: { question?: string; options?: string[]; correctAnswerIndex?: number; explanation?: string }[];
  moralOrMessage?: string;
  teachingTips?: string[] | string;
}

type Heading = 'goals' | 'about' | 'words' | 'read' | 'points' | 'think' | 'check' | 'activity' | 'remember';
const HEADINGS: Record<string, Record<Heading, string>> = {
  English: { goals: 'What we will learn', about: 'What this chapter is about', words: 'New words', read: 'Let us read', points: 'Key points', think: 'Think and talk', check: 'Quick check', activity: 'Your turn', remember: 'Remember' },
  Telugu: { goals: 'మనం ఏం నేర్చుకుంటాం', about: 'ఈ పాఠం దేని గురించి', words: 'కొత్త పదాలు', read: 'చదువుదాం', points: 'ముఖ్యాంశాలు', think: 'ఆలోచించి మాట్లాడదాం', check: 'త్వరిత పరీక్ష', activity: 'ఇప్పుడు మీ వంతు', remember: 'గుర్తుంచుకోండి' },
  Hindi: { goals: 'हम क्या सीखेंगे', about: 'यह पाठ किस बारे में है', words: 'नए शब्द', read: 'आओ पढ़ें', points: 'मुख्य बातें', think: 'सोचो और बताओ', check: 'झटपट जाँच', activity: 'अब तुम्हारी बारी', remember: 'याद रखो' },
};
const ACTIVITY: Record<string, string[]> = {
  English: ['Tell your partner what happened, in your own words.', 'Use two new words in your own sentences.', 'Draw one thing from this chapter and name it.'],
  Telugu: ['పాఠంలో ఏం జరిగిందో మీ మాటల్లో పక్కవారికి చెప్పండి.', 'రెండు కొత్త పదాలతో సొంత వాక్యాలు రాయండి.', 'పాఠంలోని ఒక విషయం బొమ్మ గీసి పేరు రాయండి.'],
  Hindi: ['पाठ में क्या हुआ, अपने शब्दों में साथी को बताओ।', 'दो नए शब्दों से अपने वाक्य बनाओ।', 'पाठ की किसी एक चीज़ का चित्र बनाकर नाम लिखो।'],
};

export const kitHeadings = (language?: string) => HEADINGS[language || ''] || HEADINGS.English;

const clean = (v: unknown, max: number) => {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6)).trim()}…`;
};
const list = (v: unknown, max: number, count: number) =>
  (Array.isArray(v) ? v : []).map((x) => clean(x, max)).filter(Boolean).slice(0, count);
const chunk = <T,>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));

/** The chapter's own text in slide-sized pieces (sentences kept whole). */
export function textSlidesOf(paragraphs: string[], maxChars = 320, maxSlides = 8): string[] {
  const sentences = paragraphs.flatMap((p) => String(p || '').replace(/\s+/g, ' ').trim().match(/[^.!?।॥]+[.!?।॥]*["'”’)]*\s*/g) || []);
  const out: string[] = [];
  let current = '';
  for (const s of sentences.map((x) => x.trim()).filter(Boolean)) {
    if (current && current.length + s.length + 1 > maxChars) {
      out.push(current);
      current = '';
    }
    current = current ? `${current} ${s}` : clean(s, maxChars);
    if (out.length === maxSlides) break;
  }
  if (current && out.length < maxSlides) out.push(current);
  return out;
}

export function buildTextKit(reading: KitReading): TeachingKit {
  const language = HEADINGS[reading.language || ''] ? String(reading.language) : 'English';
  const h = kitHeadings(language);
  const title = clean(reading.chapterTitle || 'Lesson', 90);
  const subtitle = [reading.grade, reading.subject, reading.bookTitle].map((x) => clean(x, 60)).filter(Boolean).join(' · ');
  const words = (reading.keyVocabulary || [])
    .map((v) => ({ word: clean(v.word, 40), meaning: clean(v.meaning, 120), phonetic: clean(v.phonetic, 60) }))
    .filter((v) => v.word && v.meaning)
    .slice(0, 12);
  const quiz = (reading.comprehensionQuiz || [])
    .map((q) => {
      const options = list(q.options, 90, 4);
      const answer = options[Number(q.correctAnswerIndex)] || '';
      return { question: clean(q.question, 160), options, answer, explanation: clean(q.explanation, 200) };
    })
    .filter((q) => q.question && q.options.length >= 2 && q.answer)
    .slice(0, 4);

  const slides: Slide[] = [{ kind: 'title', title, bullets: [subtitle].filter(Boolean), note: 'Ask what the children think this chapter is about from its title.' }];
  const add = (kind: SlideKind, heading: string, bullets: string[], note = '', answer?: string) => {
    if (bullets.length) slides.push({ kind, title: heading, bullets, note, ...(answer ? { answer } : {}) });
  };
  add('bullets', h.goals, list(reading.learningObjectives, 130, 4));
  add('bullets', h.about, list([reading.summary], 360, 1));
  chunk(words, 4).forEach((group) => add('words', h.words, group.map((w) => `${w.word} — ${w.meaning}`), 'Say each word aloud; the class repeats it.'));
  textSlidesOf(reading.paragraphs || []).forEach((text, i, all) => add('text', all.length > 1 ? `${h.read} (${i + 1}/${all.length})` : h.read, [text], 'Read it once, then let a child read it.'));
  add('bullets', h.points, list(reading.keyPoints, 130, 5));
  add('bullets', h.think, list(reading.discussionQuestions, 160, 4), 'Take two or three answers for each question.');
  quiz.forEach((q, i) => add('quiz', `${h.check} ${i + 1}: ${q.question}`, q.options, q.explanation, q.answer));
  add('activity', h.activity, ACTIVITY[language]);
  add('bullets', h.remember, list([reading.moralOrMessage], 200, 1));

  const flashcards: Flashcard[] = [
    ...words.map((w) => ({ kind: 'word' as const, front: w.word, back: w.meaning, hint: w.phonetic })),
    ...quiz.map((q) => ({ kind: 'question' as const, front: q.question, back: q.answer, hint: q.explanation })),
  ];
  return { version: TEACHING_KIT_VERSION, source: 'text', language, title, subtitle, slides, flashcards };
}

export const TEACHING_KIT_SCHEMA = {
  type: 'object',
  properties: {
    hook: { type: 'string' },
    summaryPoints: { type: 'array', items: { type: 'string' } },
    words: { type: 'array', items: { type: 'object', properties: { word: { type: 'string' }, meaning: { type: 'string' } }, required: ['word', 'meaning'] } },
    cards: { type: 'array', items: { type: 'object', properties: { question: { type: 'string' }, answer: { type: 'string' } }, required: ['question', 'answer'] } },
    activity: { type: 'array', items: { type: 'string' } },
    teacherTips: { type: 'array', items: { type: 'string' } },
  },
  required: ['hook', 'summaryPoints', 'words', 'cards', 'activity', 'teacherTips'],
};

export function buildTeachingKitPrompt(reading: KitReading): string {
  const language = reading.language || 'English';
  return `You prepare a lesson for a ${reading.grade || 'primary school'} ${reading.subject || ''} teacher in Telangana, India.
Use ONLY the chapter below; add no facts that are not in it. Write everything in ${language}, in that language's own script, in short simple sentences.
Return JSON with:
- hook: one question to start the lesson, linked to a child's daily life.
- summaryPoints: 3 to 5 bullet points of what the chapter says.
- words: up to 10 important words that appear in the chapter, each with a child-friendly meaning.
- cards: 4 to 8 question-and-answer flashcards answered by the chapter.
- activity: 2 or 3 short classroom activities needing only chalk, paper and talk.
- teacherTips: 2 or 3 short tips for teaching this chapter.

Chapter: ${reading.chapterTitle || ''}
"""
${(reading.paragraphs || []).join('\n').slice(0, 9000)}
"""`;
}

/** The AI's answer merged into the text kit; anything unusable keeps the text version of that part. */
export function normalizeAiKit(raw: unknown, reading: KitReading, base = buildTextKit(reading)): TeachingKit {
  const ai = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const h = kitHeadings(base.language);
  const chapter = (reading.paragraphs || []).join(' ').toLocaleLowerCase();
  const words = (Array.isArray(ai.words) ? ai.words : [])
    .map((w: any) => ({ word: clean(w?.word, 40), meaning: clean(w?.meaning, 120) }))
    // A word the chapter does not contain was made up.
    .filter((w) => w.word && w.meaning && chapter.includes(w.word.toLocaleLowerCase()))
    .filter((w, i, all) => all.findIndex((x) => x.word.toLocaleLowerCase() === w.word.toLocaleLowerCase()) === i)
    .slice(0, 12);
  const cards = (Array.isArray(ai.cards) ? ai.cards : [])
    .map((c: any) => ({ kind: 'question' as const, front: clean(c?.question, 160), back: clean(c?.answer, 160), hint: '' }))
    .filter((c) => c.front && c.back)
    .slice(0, 10);
  const points = list(ai.summaryPoints, 130, 5);
  const activity = list(ai.activity, 160, 3);
  const tips = list(ai.teacherTips, 160, 3);
  const hook = clean(ai.hook, 180);

  let slides = base.slides.map((s) => ({ ...s }));
  if (hook) slides[0].note = hook;
  if (points.length >= 2) {
    const about = slides.findIndex((s) => s.title === h.about);
    const slide: Slide = { kind: 'bullets', title: h.about, bullets: points, note: tips.join(' ') };
    if (about >= 0) slides[about] = slide;
    else slides.splice(1, 0, slide);
  }
  if (words.length >= 3) {
    const first = slides.findIndex((s) => s.kind === 'words');
    const fresh: Slide[] = chunk(words, 4).map((group) => ({ kind: 'words', title: h.words, bullets: group.map((w) => `${w.word} — ${w.meaning}`), note: 'Say each word aloud; the class repeats it.' }));
    const rest = slides.filter((s) => s.kind !== 'words');
    const at = first >= 0 ? first : Math.min(rest.length, 3);
    slides = [...rest.slice(0, at), ...fresh, ...rest.slice(at)];
  }
  if (activity.length >= 2) slides = slides.map((s) => (s.kind === 'activity' ? { ...s, bullets: activity } : s));

  const wordCards = words.length >= 3
    ? words.map((w) => ({ kind: 'word' as const, front: w.word, back: w.meaning, hint: '' }))
    : base.flashcards.filter((c) => c.kind === 'word');
  const questionCards = cards.length >= 3 ? cards : base.flashcards.filter((c) => c.kind === 'question');
  const used = points.length >= 2 || words.length >= 3 || cards.length >= 3;
  return { ...base, source: used ? 'ai' : 'text', slides, flashcards: [...wordCards, ...questionCards] };
}
