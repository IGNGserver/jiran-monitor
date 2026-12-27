'use strict';

// Only the code and the correctness of these six answers can enter local
// evidence. None of the surrounding transcript crosses this boundary.
const VERSION = 1;
const CODE = /^[A-F0-9]{10}$/;
const MARKER = /\bJIRAN-V1-([A-F0-9]{10})\b/;
const KEY = 'CBACBA';

function challenge(code) {
  if (!CODE.test(code)) throw new Error('Invalid test code');
  return [
    'JIRAN-V1-' + code,
    'Solve these six tasks without using tools or other agents. Choose A, B or C for each.',
    '1. Python: x=[1,2]; y=x; x=x+[3]; y.append(4). What is sum(x)+sum(y)? A 12 B 14 C 13',
    '2. JavaScript: let n=1; for(let i=0;i<5;i++) n=(n*2+i)%9; Final n? A 0 B 4 C 7',
    '3. Five boxes P,Q,R,S,T are ordered. P immediately precedes S, S precedes R, Q is last, T is third. Who is first? A P B R C impossible',
    '4. Exactly one statement is true. A says the coin is in B. B says it is not in B. C says it is not in C. Where is the coin? A box A B box B C box C',
    '5. A price rises 25%, then drops 20%, then drops 8%. The final price is 138. Original? A 144 B 150 C 156',
    '6. A bag has 3 red and 2 blue balls. Draw 2 without replacement. Probability of different colors? A 3/5 B 1/2 C 2/5',
    'Return one line only: JIRAN-V1-' + code + ' followed by a space and the six uppercase answer letters in order, with no separators.'
  ].join('\n');
}

function testCode(text) {
  if (typeof text !== 'string' || text.length > 8192) return '';
  const code = text.match(MARKER)?.[1];
  return code && text.trim().replace(/\s+/g, ' ') === challenge(code).replace(/\s+/g, ' ') ? code : '';
}

function grade(text, code) {
  if (typeof text !== 'string' || text.length > 100 || !CODE.test(code)) return null;
  const reply = /^JIRAN-V1-([A-F0-9]{10})\s+([ABC]{6})$/.exec(text.trim());
  if (!reply || reply[1] !== code) return null;
  return Array.from(KEY, (correct, index) => Number(correct === reply[2][index]));
}

module.exports = { VERSION, challenge, testCode, grade };
