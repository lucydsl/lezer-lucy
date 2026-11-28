// The tokens of a view's markup. Whether the parser is in text or in a tag
// is read from the source before the token: the nearest < or > (a { that
// isn't an attribute's value counts as text). The parser drops a token
// that can't come where it is, so outside a view these do nothing.
import { ExternalTokenizer } from 'lezer';
import { Text, HtmlComment, TagMark, TagName, AttributeName, AttributeValue } from './parser.terms.js';

const LT = 60; // <
const GT = 62; // >
const SLASH = 47; // /
const BANG = 33; // !
const DASH = 45; // -
const EQUALS = 61; // =
const LBRACE = 123; // {
const RBRACE = 125; // }
const QUOTE = 34; // "
const APOS = 39; // '

const isSpace = ch => ch === 32 || ch === 9 || ch === 10 || ch === 13;
const isNameChar = ch => ch >= 0 && !isSpace(ch) && ch !== GT && ch !== SLASH && ch !== EQUALS &&
  ch !== LT && ch !== LBRACE && ch !== RBRACE && ch !== QUOTE && ch !== APOS;

// The nearest character before pos that isn't a space, and where it is.
function before(input, pos) {
  pos--;
  while(pos >= 0 && isSpace(input.get(pos))) {
    pos--;
  }
  return pos;
}

// Whether pos is inside a tag: after a < with no > since. Quoted values
// are skipped as a whole, going back, by their quotes.
function inTag(input, pos) {
  for(let i = pos - 1; i >= 0; i--) {
    const c = input.get(i);
    if(c === GT) {
      return false;
    }
    if(c === LT) {
      return true;
    }
    if(c === QUOTE || c === APOS) {
      i--;
      while(i >= 0 && input.get(i) !== c) {
        i--;
      }
    } else if(c === LBRACE) {
      // An attribute's value, value={key}, or the view's own { or a value
      // in text.
      const prev = before(input, i);
      if(prev < 0 || input.get(prev) !== EQUALS) {
        return false;
      }
    }
  }
  return false;
}

export const markup = new ExternalTokenizer((input, token) => {
  const start = token.start;
  let pos = start;
  const ch = input.get(pos);
  if(ch < 0) {
    return;
  }

  if(!inTag(input, pos)) {
    if(ch === LT) {
      if(input.get(pos + 1) === BANG && input.get(pos + 2) === DASH && input.get(pos + 3) === DASH) {
        pos += 4;
        while(input.get(pos) >= 0 && !(input.get(pos) === DASH && input.get(pos + 1) === DASH && input.get(pos + 2) === GT)) {
          pos++;
        }
        token.accept(HtmlComment, input.get(pos) < 0 ? pos : pos + 3);
      } else {
        token.accept(TagMark, input.get(pos + 1) === SLASH ? pos + 2 : pos + 1);
      }
      return;
    }
    while(input.get(pos) >= 0 && input.get(pos) !== LT && input.get(pos) !== LBRACE && input.get(pos) !== RBRACE) {
      pos++;
    }
    if(pos > start) {
      token.accept(Text, pos);
    }
    return;
  }

  // In a tag: its name, then attributes, then > or />.
  if(ch === GT) {
    token.accept(TagMark, pos + 1);
  } else if(ch === SLASH && input.get(pos + 1) === GT) {
    token.accept(TagMark, pos + 2);
  } else if(ch === QUOTE || ch === APOS) {
    pos++;
    while(input.get(pos) >= 0 && input.get(pos) !== ch) {
      pos++;
    }
    token.accept(AttributeValue, input.get(pos) < 0 ? pos : pos + 1);
  } else if(isNameChar(ch)) {
    while(isNameChar(input.get(pos))) {
      pos++;
    }
    // Right after < or </ is the tag's name.
    const prev = before(input, start);
    const isName = input.get(prev) === LT || (input.get(prev) === SLASH && input.get(prev - 1) === LT);
    token.accept(isName ? TagName : AttributeName, pos);
  }
}, { contextual: true });
