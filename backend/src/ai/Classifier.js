class Classifier {
  constructor() {
    this.vocabulary = new Set();
    this.classes = new Set();
    this.documents = []; // Array of { tokens, label }
    this.classDocCounts = {}; // label -> count
    this.wordCountsPerClass = {}; // label -> { word -> count }
    this.classWordTotals = {}; // label -> total words count
    this.priorProbabilities = {}; // label -> probability
    this.vocabularySize = 0;
  }

  tokenize(text) {
    if (!text) return [];
    // Lowercase, remove punctuation, split by space
    return text
      .toLowerCase()
      .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?"']/g, '')
      .split(/\s+/)
      .filter(token => token.length > 2); // Filter short words
  }

  addDocument(text, label) {
    const tokens = this.tokenize(text);
    if (tokens.length === 0) return;

    this.classes.add(label);
    this.documents.push({ tokens, label });

    // Initialize counts
    if (!this.classDocCounts[label]) {
      this.classDocCounts[label] = 0;
      this.wordCountsPerClass[label] = {};
      this.classWordTotals[label] = 0;
    }

    this.classDocCounts[label]++;

    for (const token of tokens) {
      this.vocabulary.add(token);
      this.wordCountsPerClass[label][token] = (this.wordCountsPerClass[label][token] || 0) + 1;
      this.classWordTotals[label]++;
    }
  }

  train() {
    const totalDocs = this.documents.length;
    this.vocabularySize = this.vocabulary.size;

    for (const label of this.classes) {
      // Prior probability P(C)
      this.priorProbabilities[label] = this.classDocCounts[label] / totalDocs;
    }
  }

  classify(text) {
    const tokens = this.tokenize(text);
    if (tokens.length === 0) {
      return { label: 'general', score: 1.0 };
    }

    let bestLabel = 'general';
    let bestScore = -Infinity;
    const scores = {};

    for (const label of this.classes) {
      // Calculate log probability to avoid floating point underflow:
      // log(P(C)) + sum(log(P(w|C)))
      let score = Math.log(this.priorProbabilities[label]);

      for (const token of tokens) {
        // Laplace smoothing: P(w|C) = (count(w, C) + 1) / (total_words_in_C + vocabulary_size)
        const wordCount = this.wordCountsPerClass[label][token] || 0;
        const totalWords = this.classWordTotals[label];
        const conditionalProb = (wordCount + 1) / (totalWords + this.vocabularySize);
        score += Math.log(conditionalProb);
      }

      scores[label] = score;

      if (score > bestScore) {
        bestScore = score;
        bestLabel = label;
      }
    }

    return { label: bestLabel, scores };
  }

  save() {
    return JSON.stringify({
      vocabulary: Array.from(this.vocabulary),
      classes: Array.from(this.classes),
      classDocCounts: this.classDocCounts,
      wordCountsPerClass: this.wordCountsPerClass,
      classWordTotals: this.classWordTotals,
      priorProbabilities: this.priorProbabilities,
      vocabularySize: this.vocabularySize
    });
  }

  load(jsonString) {
    const data = JSON.parse(jsonString);
    this.vocabulary = new Set(data.vocabulary);
    this.classes = new Set(data.classes);
    this.classDocCounts = data.classDocCounts;
    this.wordCountsPerClass = data.wordCountsPerClass;
    this.classWordTotals = data.classWordTotals;
    this.priorProbabilities = data.priorProbabilities;
    this.vocabularySize = data.vocabularySize;
  }
}

module.exports = Classifier;
