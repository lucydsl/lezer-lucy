// The tokens of a view's markup. Whether the parser is in text or in a tag
// is read from the source before the token: the nearest < or > (a { that
// isn't an attribute's value counts as text). The parser drops a token
// that can't come where it is, so outside a view these do nothing. Inside
// a quoted value with values in it, class="a {b} c", the text after a
// value is found the same way: by going back over the values and the text
// to the quote after an =.
import { ExternalTokenizer } from 'lezer';
import {
  Text, HtmlComment, TagMark, TagName, AttributeName, LucyPrefix, quoted,
  doubleOpen, doubleText, doubleClose, singleOpen, singleText, singleClose
} from './parser.terms.js';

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

// Where the prefix of a Lucy attribute name (on:, set: or ref:) ends, if
// the name from start to end has one and something after it, else start.
const PREFIXES = ['on:', 'set:', 'ref:'];
function lucyPrefix(input, start, end) {
  for(const prefix of PREFIXES) {
    if(end - start > prefix.length && [...prefix].every((c, i) => input.get(start + i) === c.charCodeAt(0))) {
      return start + prefix.length;
    }
  }
  return start;
}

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

// The text of a quoted value up to its next value or its closing quote.
function quotedText(input, token, pos, quote, text, close) {
  const start = pos;
  while(input.get(pos) >= 0 && input.get(pos) !== quote && input.get(pos) !== LBRACE) {
    pos++;
  }
  if(input.get(pos) === LBRACE) {
    if(pos > start) {
      token.accept(text, pos);
    }
  } else {
    token.accept(close, input.get(pos) < 0 ? pos : pos + 1);
  }
}

const isValueChar = ch => (ch >= 48 && ch <= 57) || (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) ||
  ch === 95 || ch === 36 || ch >= 0xa1 || ch === 46 || ch === 33 || ch === 45 || ch === 40 || ch === 41 || isSpace(ch);

// Where the { of the value whose } is at pos is: back over a key, a path,
// a !, a part(name), or a quoted literal. -1 if it isn't a value.
function valueStart(input, pos) {
  let i = pos - 1;
  while(i >= 0 && isSpace(input.get(i))) {
    i--;
  }
  const c = input.get(i);
  if(c === QUOTE || c === APOS) {
    i--;
    while(i >= 0 && !(input.get(i) === c && input.get(i - 1) !== 92)) {
      i--;
    }
    i--;
  }
  while(i >= 0 && isValueChar(input.get(i))) {
    i--;
  }
  return input.get(i) === LBRACE ? i : -1;
}

// Past the value whose { is at pos: to its }, over any quoted literal.
function valueEnd(input, pos) {
  for(let i = pos + 1; input.get(i) >= 0; i++) {
    const c = input.get(i);
    if(c === QUOTE || c === APOS) {
      i++;
      while(input.get(i) >= 0 && input.get(i) !== c) {
        if(input.get(i) === 92) {
          i++;
        }
        i++;
      }
    } else if(c === RBRACE) {
      return i + 1;
    }
  }
  return -1;
}

// The quote of the attribute whose text pos is in, right after a value's
// }, or -1 if it isn't one. Back over the values to the tag's <, then
// forward from it to pos, through the quotes and values.
function mixedQuote(input, pos) {
  if(input.get(pos - 1) !== RBRACE) {
    return -1;
  }
  let i = pos - 1;
  while(i >= 0 && input.get(i) !== LT) {
    const c = input.get(i);
    if(c === RBRACE) {
      i = valueStart(input, i);
      if(i < 0) {
        return -1;
      }
    } else if(c === GT || c === LBRACE) {
      return -1;
    }
    i--;
  }
  if(i < 0) {
    return -1;
  }
  let quote = -1;
  for(i++; i < pos;) {
    const c = input.get(i);
    if(c === LBRACE) {
      i = valueEnd(input, i);
      if(i < 0) {
        return -1;
      }
    } else if(quote >= 0) {
      if(c === quote) {
        quote = -1;
      }
      i++;
    } else if(c === QUOTE || c === APOS) {
      quote = c;
      i++;
    } else {
      i++;
    }
  }
  return quote;
}

export const markup = new ExternalTokenizer((input, token) => {
  const start = token.start;
  let pos = start;
  const ch = input.get(pos);
  if(ch < 0) {
    return;
  }

  // After a value in a quoted attribute: more of its text.
  const quote = mixedQuote(input, pos);
  if(quote === QUOTE) {
    quotedText(input, token, pos, QUOTE, doubleText, doubleClose);
    return;
  }
  if(quote === APOS) {
    quotedText(input, token, pos, APOS, singleText, singleClose);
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
    // A quoted value, or the start of one with values in it.
    pos++;
    while(input.get(pos) >= 0 && input.get(pos) !== ch && input.get(pos) !== LBRACE) {
      pos++;
    }
    if(input.get(pos) === LBRACE) {
      token.accept(ch === QUOTE ? doubleOpen : singleOpen, pos);
    } else {
      token.accept(quoted, input.get(pos) < 0 ? pos : pos + 1);
    }
  } else if(isNameChar(ch)) {
    while(isNameChar(input.get(pos))) {
      pos++;
    }
    // Right after < or </ is the tag's name.
    const prev = before(input, start);
    const isName = input.get(prev) === LT || (input.get(prev) === SLASH && input.get(prev - 1) === LT);
    if(isName) {
      token.accept(TagName, pos);
      return;
    }
    // An attribute name that starts with on:, set: or ref: is Lucy's, and
    // its prefix is a token of its own; the rest of the name, after the
    // colon, is an AttributeName. Other prefixes, xlink:href, are HTML's.
    const prefix = lucyPrefix(input, start, pos);
    token.accept(prefix > start ? LucyPrefix : AttributeName, prefix > start ? prefix : pos);
  }
}, { contextual: true });
