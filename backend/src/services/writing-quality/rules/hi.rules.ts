/**
 * Hindi / Hinglish writing-quality rules.
 * Each rule is data — the linter reads this, nothing is hard-coded in prompts.
 * version: 1
 */

export interface WritingRule {
  id: string;
  version: number;
  category: string;
  severity: 'info' | 'warn' | 'error';
  /** Contexts this rule applies to. */
  contexts: Array<'narration' | 'dialogue' | 'title' | 'caption'>;
  /** Detector: regex source string (applied case-insensitively with Unicode flag). */
  pattern?: string;
  /** Explicit wordlist to match whole words / substrings for Devanagari (no \b). */
  wordlist?: string[];
  /** Human-readable reason. */
  why: string;
  /** Concrete suggestion / replacement hint. */
  suggestion: string;
}

const rules: WritingRule[] = [
  // ── Over-formal / over-Sanskritized vocabulary ─────────────────────────────
  {
    id: 'hi-formal-atyant',
    version: 1,
    category: 'formal-vocab',
    severity: 'warn',
    contexts: ['narration', 'dialogue'],
    wordlist: ['अत्यंत', 'अत्यन्त'],
    why: 'Sanskrit-heavy register that no child (and few adults) uses in speech.',
    suggestion: 'बहुत',
  },
  {
    id: 'hi-formal-tatpashchat',
    version: 1,
    category: 'formal-vocab',
    severity: 'warn',
    contexts: ['narration', 'dialogue'],
    wordlist: ['तत्पश्चात', 'तत्पश्चात्'],
    why: 'Archaic connective; sounds like a legal document, not a story.',
    suggestion: 'फिर / उसके बाद',
  },
  {
    id: 'hi-formal-kintu',
    version: 1,
    category: 'formal-vocab',
    severity: 'warn',
    contexts: ['dialogue'],
    wordlist: ['किंतु', 'किन्तु'],
    why: 'Formal Sanskrit conjunction. Children say "पर" or "लेकिन".',
    suggestion: 'पर / लेकिन',
  },
  {
    id: 'hi-formal-atah',
    version: 1,
    category: 'formal-vocab',
    severity: 'warn',
    contexts: ['dialogue'],
    wordlist: ['अतः'],
    why: 'Formal Sanskrit "therefore". Children say "इसलिए".',
    suggestion: 'इसलिए',
  },
  {
    id: 'hi-formal-sampurn',
    version: 1,
    category: 'formal-vocab',
    severity: 'info',
    contexts: ['narration', 'dialogue'],
    wordlist: ['सम्पूर्ण', 'संपूर्ण'],
    why: 'Over-formal "complete/entire". Prefer "पूरा" in storytelling.',
    suggestion: 'पूरा / सारा',
  },
  {
    id: 'hi-formal-uprant',
    version: 1,
    category: 'formal-vocab',
    severity: 'warn',
    contexts: ['narration', 'dialogue'],
    wordlist: ['उपरांत', 'उपरान्त'],
    why: 'Archaic "after". Use "बाद में" or "फिर".',
    suggestion: 'बाद में / फिर',
  },
  {
    id: 'hi-formal-hetu',
    version: 1,
    category: 'formal-vocab',
    severity: 'warn',
    contexts: ['dialogue'],
    wordlist: ['हेतु'],
    why: 'Formal "for / because of". In speech children say "के लिए".',
    suggestion: 'के लिए',
  },

  // ── Literal translations of English AI phrases ─────────────────────────────
  {
    id: 'hi-aitell-dhyan-dene',
    version: 1,
    category: 'ai-tell',
    severity: 'error',
    contexts: ['narration', 'dialogue'],
    wordlist: ['यह ध्यान देने योग्य है', 'यह ध्यान देने लायक है'],
    why: 'Direct translation of "it is worth noting" — a classic AI phrase.',
    suggestion: 'Remove it; say the fact directly.',
  },
  {
    id: 'hi-aitell-mahatvpurn',
    version: 1,
    category: 'ai-tell',
    severity: 'error',
    contexts: ['narration', 'dialogue'],
    wordlist: ['यह महत्वपूर्ण है कि', 'यह महत्त्वपूर्ण है कि'],
    why: 'Translation of "it is important that" — AI signposting.',
    suggestion: 'State the point directly instead.',
  },
  {
    id: 'hi-aitell-yatra',
    version: 1,
    category: 'ai-tell',
    severity: 'warn',
    contexts: ['narration'],
    wordlist: ['एक यात्रा पर निकल पड़े', 'एक यात्रा पर निकले'],
    why: 'Translation of "embarked on a journey" — overused AI opener.',
    suggestion: 'Describe the specific first step instead.',
  },
  {
    id: 'hi-aitell-praman',
    version: 1,
    category: 'ai-tell',
    severity: 'warn',
    contexts: ['narration'],
    wordlist: ['का प्रमाण है', 'इस बात का प्रमाण'],
    why: 'Translation of "is a testament to".',
    suggestion: 'Show the evidence with a concrete detail.',
  },

  // ── Characters naming their own emotion ────────────────────────────────────
  {
    id: 'hi-emotion-self-label',
    version: 1,
    category: 'show-dont-tell',
    severity: 'warn',
    contexts: ['dialogue'],
    // Matches "मैं बहुत खुश हूँ", "मैं बहुत दुखी हूँ", "मैं डरा हुआ हूँ", etc.
    pattern: 'मैं (बहुत |बड़ा |काफी )?(खुश|दुखी|उदास|डरा( हुआ)?|घबराया( हुआ)?|परेशान|निराश|क्रोधित|गुस्से में|हैरान) (हूँ|हूं|था|थी)',
    why: 'Characters naming their emotion instead of showing it through words or action.',
    suggestion: 'Replace with a line that *shows* the emotion: a question, an action, a physical description.',
  },

  // ── Interjection overuse ───────────────────────────────────────────────────
  {
    id: 'hi-interjection-line-start',
    version: 1,
    category: 'style',
    severity: 'warn',
    contexts: ['narration', 'dialogue'],
    // Flags a line that opens with one of these common interjections
    pattern: '^(वाह[!|,]?|अरे वाह[!|,]?|ओह[!|,]?|आह[!|,]?|हाय[!|,]?|अरे[!|,]?) ',
    why: 'Every line starting with an interjection makes speech sound repetitive and AI-generated.',
    suggestion: 'Use an interjection at most once per story; express the same feeling through sentence structure.',
  },

  // ── Moral spelled out in narration ────────────────────────────────────────
  {
    id: 'hi-explicit-moral',
    version: 1,
    category: 'ai-tell',
    severity: 'error',
    contexts: ['narration'],
    wordlist: [
      'इस कहानी से हमें यह सीख मिलती है',
      'इससे हमें यह सीख मिलती है',
      'इस कहानी की सीख है',
      'कहानी का सार यह है',
      'तो दोस्तों आज हमने सीखा',
      'आज की सीख है',
    ],
    why: 'Spelling out the moral is an AI tell. The story should show it, not announce it.',
    suggestion: 'Let the final scene show the outcome; remove the moral statement. Keep it only if the template specifically asks for a lesson line.',
  },

  // ── Repeated form of address ───────────────────────────────────────────────
  {
    id: 'hi-repeated-address',
    version: 1,
    category: 'style',
    severity: 'warn',
    contexts: ['narration', 'dialogue'],
    wordlist: ['दोस्तों', 'प्यारे बच्चों', 'प्यारे दोस्तों'],
    why: 'Repeated catchphrase address is an AI tell and breaks immersion.',
    suggestion: 'Use it at most once in the whole story.',
  },

  // ── Latin-script English inside a Devanagari sentence ─────────────────────
  {
    id: 'hi-latin-in-devanagari',
    version: 1,
    category: 'script-mixing',
    severity: 'error',
    contexts: ['narration', 'dialogue'],
    // Matches any Latin word (2+ letters) adjacent to Devanagari text
    pattern: '[\\u0900-\\u097F][^\\u0900-\\u097F\\n]{0,5}[a-zA-Z]{2,}|[a-zA-Z]{2,}[^\\u0900-\\u097F\\n]{0,5}[\\u0900-\\u097F]',
    why: 'Latin-script English words inside a Hindi sentence break TTS and look like an error.',
    suggestion: 'Write the word in Devanagari (स्कूल, टीचर, बॉल) or rewrite the sentence in English.',
  },

  // ── Markdown or emoji inside spoken text ─────────────────────────────────
  {
    id: 'hi-markdown-in-text',
    version: 1,
    category: 'artifact',
    severity: 'error',
    contexts: ['narration', 'dialogue'],
    pattern: '\\*{1,2}[^\\*]+\\*{1,2}|#{1,3} |[\\uD83C-\\uDBFF\\uDC00-\\uDFFF]|[\\u2600-\\u27BF]',
    why: 'Markdown and emoji corrupt TTS audio generation.',
    suggestion: 'Remove all * ** # and emoji from spoken text.',
  },
];

export default rules;
