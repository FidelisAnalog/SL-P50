# Z80 core: licence and changes

`z80core.js` in this folder is Z80.js by Molly Howell (https://github.com/DrGoldfire/Z80.js), used under the MIT licence below.
It is not covered by this repository's own licence.

## Changes made to it here

Each is marked `[SL-P50]` in the file.

1. **DI takes effect at once.** The original deferred DI by one instruction. A real Z80 does not. The firmware this
   player runs does DI in its scheduler before changing a task's state; with the delay an interrupt could get in
   between, and after about half a minute a task was left marked as running but never scheduled again.
2. **Four read-only accessors added:** `get_pc`, `get_sp`, `get_iff1`, `get_iy`.
3. **Loads outside a browser page.** The check for being called without `new` no longer assumes a `window`, and
   `module.exports` is set, so the file also loads in a Web Worker and in Node.

## The MIT License (MIT)

Copyright © Molly Howell

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
