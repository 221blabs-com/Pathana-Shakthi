import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTeachingKitPrompt, buildTextKit, normalizeAiKit, textSlidesOf } from './teachingKit';

const reading = {
  chapterTitle: 'The Clever Crow',
  grade: 'Class 3',
  subject: 'English',
  language: 'English',
  summary: 'A thirsty crow finds a pot and drops stones in it.',
  paragraphs: ['A crow was very thirsty. He saw a pot with a little water.', 'He dropped stones into the pot. The water came up and he drank it.'],
  learningObjectives: ['Retell the story'],
  keyVocabulary: [{ word: 'thirsty', meaning: 'wanting water', phonetic: '' }, { word: 'pot', meaning: 'a round vessel', phonetic: '' }],
  comprehensionQuiz: [
    { question: 'What did the crow drop?', options: ['Stones', 'Leaves', 'Sticks'], correctAnswerIndex: 0, explanation: 'He used stones.' },
    { question: 'Broken question', options: ['Only one'], correctAnswerIndex: 0 },
  ],
};

test('a deck and flashcards come straight from the published chapter', () => {
  const kit = buildTextKit(reading);
  assert.equal(kit.slides[0].kind, 'title');
  assert.ok(kit.slides.some((s) => s.kind === 'words' && s.bullets.includes('thirsty — wanting water')));
  const quiz = kit.slides.filter((s) => s.kind === 'quiz');
  assert.equal(quiz.length, 1, 'a question with one option is left out');
  assert.equal(quiz[0].answer, 'Stones');
  assert.ok(kit.slides.every((s) => s.bullets.length > 0));
  assert.deepEqual(kit.flashcards.map((c) => c.front), ['thirsty', 'pot', 'What did the crow drop?']);
});

test('a chapter with only a title still gives a usable deck', () => {
  const kit = buildTextKit({ chapterTitle: 'పాఠం', language: 'Telugu' });
  assert.ok(kit.slides.length >= 2);
  assert.equal(kit.flashcards.length, 0);
  assert.equal(kit.language, 'Telugu');
});

test('long text is split at sentence ends, for Indian punctuation too', () => {
  const parts = textSlidesOf(['यह पहला वाक्य है। यह दूसरा वाक्य है। यह तीसरा वाक्य है।'], 40);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.endsWith('।')));
});

test('the AI pass is used only where it is grounded in the chapter', () => {
  const kit = normalizeAiKit(
    {
      hook: 'When were you last very thirsty?',
      summaryPoints: ['A crow is thirsty.', 'He drops stones.'],
      words: [{ word: 'crow', meaning: 'a black bird' }, { word: 'water', meaning: 'what we drink' }, { word: 'stones', meaning: 'small rocks' }, { word: 'dinosaur', meaning: 'not in the story' }],
      cards: [{ question: 'Who was thirsty?', answer: 'The crow' }],
      activity: ['Act it out.', 'Drop pebbles in a glass.'],
      teacherTips: ['Use a real glass.'],
    },
    reading
  );
  assert.equal(kit.source, 'ai');
  assert.ok(!kit.flashcards.some((c) => c.front === 'dinosaur'));
  assert.ok(kit.flashcards.some((c) => c.front === 'stones'));
  assert.ok(kit.flashcards.some((c) => c.front === 'What did the crow drop?'), 'too few AI cards keeps the quiz cards');
  assert.equal(kit.slides[0].note, 'When were you last very thirsty?');
});

test('a useless AI answer keeps the text kit', () => {
  const kit = normalizeAiKit({ words: 'nope' }, reading);
  assert.equal(kit.source, 'text');
  assert.deepEqual(kit.slides, buildTextKit(reading).slides);
});

test('the prompt carries the language and the chapter only', () => {
  const prompt = buildTeachingKitPrompt({ ...reading, language: 'Hindi' });
  assert.match(prompt, /Write everything in Hindi/);
  assert.match(prompt, /thirsty/);
});
