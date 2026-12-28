/**
 * porter.js: the Porter stemmer for the viewer's word highlights, generated from src/lib/porter.ts
 * (types stripped). Keep the two in step; search uses SQLite FTS5's porter tokenizer.
 */
(function () {
var step2list = {
  ational: 'ate', tional: 'tion', enci: 'ence', anci: 'ance', izer: 'ize', bli: 'ble', alli: 'al',
  entli: 'ent', eli: 'e', ousli: 'ous', ization: 'ize', ation: 'ate', ator: 'ate', alism: 'al',
  iveness: 'ive', fulness: 'ful', ousness: 'ous', aliti: 'al', iviti: 'ive', biliti: 'ble', logi: 'log',
};
var step3list = {
  icate: 'ic', ative: '', alize: 'al', iciti: 'ic', ical: 'ic', ful: '', ness: '',
};

var c = '[^aeiou]';
var v = '[aeiouy]';
var C = c + '[^aeiouy]*';
var V = v + '[aeiou]*';
var mgr0 = new RegExp('^(' + C + ')?' + V + C);
var meq1 = new RegExp('^(' + C + ')?' + V + C + '(' + V + ')?$');
var mgr1 = new RegExp('^(' + C + ')?' + V + C + V + C);
var sV = new RegExp('^(' + C + ')?' + v);
var cvc = new RegExp('^' + C + v + '[^aeiouwxy]$');
var doubleC = /([^aeiouylsz])\1$/;

var STEP2 = /^(.+?)(ational|tional|enci|anci|izer|bli|alli|entli|eli|ousli|ization|ation|ator|alism|iveness|fulness|ousness|aliti|iviti|biliti|logi)$/;
var STEP3 = /^(.+?)(icate|ative|alize|iciti|ical|ful|ness)$/;
var STEP4 = /^(.+?)(al|ance|ence|er|ic|able|ible|ant|ement|ment|ent|ou|ism|ate|iti|ous|ive|ize)$/;
var STEP4B = /^(.+?)(s|t)(ion)$/;

/** Stem one lowercase token. Tokens shorter than 3 or longer than 64 chars pass through, as in FTS5. */
function stem(word) {
  if (word.length < 3 || word.length > 64) return word;
  var w = word;
  var firstY = w[0] === 'y';
  if (firstY) w = 'Y' + w.slice(1);
  var m;

  // Step 1a
  if ((m = /^(.+?)(ss|i)es$/.exec(w))) w = m[1] + m[2];
  else if ((m = /^(.+?)([^s])s$/.exec(w))) w = m[1] + m[2];

  // Step 1b
  if ((m = /^(.+?)eed$/.exec(w))) {
    if (mgr0.test(m[1])) w = w.slice(0, -1);
  } else if ((m = /^(.+?)(ed|ing)$/.exec(w))) {
    var s = m[1];
    if (sV.test(s)) {
      w = s;
      if (/(at|bl|iz)$/.test(w)) w += 'e';
      else if (doubleC.test(w)) w = w.slice(0, -1);
      else if (cvc.test(w)) w += 'e';
    }
  }

  // Step 1c
  if ((m = /^(.+?)y$/.exec(w)) && sV.test(m[1])) w = m[1] + 'i';

  // Step 2
  if ((m = STEP2.exec(w)) && mgr0.test(m[1])) w = m[1] + step2list[m[2]];

  // Step 3
  if ((m = STEP3.exec(w)) && mgr0.test(m[1])) w = m[1] + step3list[m[2]];

  // Step 4
  if ((m = STEP4.exec(w))) {
    if (mgr1.test(m[1])) w = m[1];
  } else if ((m = STEP4B.exec(w))) {
    var s = m[1] + m[2];
    if (mgr1.test(s)) w = s;
  }

  // Step 5
  if ((m = /^(.+?)e$/.exec(w))) {
    var s = m[1];
    if (mgr1.test(s) || (meq1.test(s) && !cvc.test(s))) w = s;
  }
  if (/ll$/.test(w) && mgr1.test(w)) w = w.slice(0, -1);

  if (firstY) w = 'y' + w.slice(1);
  return w;
}
  window.dpStem = stem;
})();
