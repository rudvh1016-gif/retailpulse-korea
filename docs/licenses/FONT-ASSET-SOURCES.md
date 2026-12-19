# 2026-11-01 shopping report glyph correction

The static report corpus adds U+B790/U+C0C0/U+CC60 (랐/샀/챠) to the existing 1,536-codepoint subset. Using the same pinned official Pretendard 1.3.9 TTF and FontTools 4.66.0/Brotli 1.2.0, preserve the original layout features, all name/fvar records and every existing codepoint. Existing glyph outlines and advance widths match at weights 100/400/900. The file grows from 231,380 to 231,748 bytes (+368), with 1,539 codepoints. SHA-256: `8a8517c9e1a92f9eea96eea10c8a8546b8b4f46c9ab4049afa19b2784bc8293e`. Actual cmap/hash regenerate both coverage and protected-font fixtures. Report HTML/JS now belong to the tested corpus. A versioned report-only font URL refreshes the cached subset immediately.

# 2026-11-01 approved shopping entry

The approved title `외국인은 뭘 살까?` adds only U+BB58 (`뭘`). The pinned Pretendard 1.3.9 TTF SHA-256 below was verified. FontTools 4.66.0/Brotli 1.2.0 retain the previous cmap union, layout feature set, KORETAIL name records, fvar axes and named-instance IDs. Coverage grows 1,535→1,536 codepoints and size 231,104→231,380 bytes; no prior codepoint is removed. The actual font hash and cmap regenerate the coverage fixture. Font SHA-256: `2b43b85e9a287575555e02b185e4b17168cc01e26b2e3b6f8d61e88ed8b486dd`.

# Local font asset provenance

## 2026-10-10 monthly comparison copy

The requested title `오늘과 비슷한 항공편 구성` adds Hangul U+C2B7 (`슷`).
Using the pinned Pretendard 1.3.9 TTF and SHA-256 below, FontTools 4.66.0 /
Brotli 1.2.0 subset the union of the previous cmap and that one codepoint.
The previous layout feature set and all KORETAIL name/fvar records are retained.
No previous codepoint, family, weight or variation instance is removed.
The font grows from 226,772 to 227,508 bytes (1,508 to 1,509 codepoints);
the coverage fixture is regenerated from the actual new cmap and file hash.
This avoids a fallback slice download and font swap for the new title.
The scoped font approval preserves the existing protected path list and UI Lock.

## 2026-10-04 separate passenger tax-refund preview

The subsequent departure-rule copy adds SC U+68AD/U+7968 (2272→2274)
and JP U+512A/U+7D4C (1881→1883), preserving all previous codepoints.
Final sizes: SC 284732/288808; JP 221876/223940 bytes. Same pinned sources,
tools, families, weights, licenses and budgets. Korean is still unchanged.

Pinned Noto CJK 2.004 sources and SHA-256 values below were verified again.
FontTools 4.66.0/Brotli 1.2.0 added the union of the previous cmap and only
new locale copy. SC adds U+6258/U+63CF/U+65C1 (2269→2272 points per weight),
JP adds U+6E80 (1880→1881). Existing glyphs, family names and 400/600 weights
remain. SC sizes 284644/288504 bytes; JP 221432/223784, below 320 KB each.
KORETAIL Sans is unchanged. Active owner locks record the four new hashes.
This font refresh belongs to the separate passenger-preview branch, not PR254.

The files under `public/fonts/` are static web assets and are not part of the
Worker JavaScript bundle. They are covered by the SIL Open Font License 1.1
texts in this directory.

## Pretendard

- Release: Pretendard 1.3.9
- Source TTF: `https://raw.githubusercontent.com/orioncactus/pretendard/v1.3.9/packages/pretendard/dist/public/variable/PretendardVariable.ttf`
- Source TTF SHA-256: `3090ccde0442bb347aa7685d9ba8b17436a60682df6e8f92a9a670de14056e22`
- Official full WOFF2: `https://raw.githubusercontent.com/orioncactus/pretendard/v1.3.9/packages/pretendard/dist/web/variable/woff2/PretendardVariable.woff2`
- Official full WOFF2 SHA-256: `9599f12fd42fc0bce1cd50b47a0c022e108d7aa64dd0d1bb0ed44f3282d900b4`

`public/fonts/pretendard/PretendardVariable.subset.{0..91}.woff2` are the 92
unmodified official dynamic-subset slices of Pretendard 1.3.9
(`packages/pretendard/dist/web/variable/woff2-dynamic-subset/`, taken from the
`pretendard@1.3.9` npm package; sha256 of each in
`tests/fixtures/pretendard-slices.json`). They replace the single 2,057,688-byte
`pretendard-variable.woff2` (sha256 above), which was the same font in one file.
Each slice keeps upstream's `unicode-range`, so a page downloads only the slices
holding the characters it draws. The slices together carry every modern Hangul
syllable, as the whole face did, and are loaded only for changeable official
Korean text. No glyph data was altered.

`koretail-sans-variable.woff2` is a FontTools/Brotli subset generated from the
same TTF and every text-bearing `.ts`, `.tsx`, `.css`, `.mjs`, and `.json`
source under `app/` and `lib/`, plus the product's shared punctuation ranges.
The corpus also includes every short-form `Intl.DisplayNames` region label
reachable from the checked-in airline registry and a read-only snapshot of the
public Production facility/live-summary text (1,221 facility rows, retrieved
2026-09-04 UTC). Provider-owned Korean strings use the complete upstream face
first; the subset and CJK faces provide the mixed-script fallback used by the
official records.
Because Pretendard is a Reserved Font Name under its OFL, every font-family,
full-name, PostScript-name, variation-prefix, and named-instance record in the
modified font is renamed to `KORETAIL Sans`; copyright, trademark, attribution,
version, and license records remain unchanged.

## Noto Sans CJK

- Release: Noto Sans CJK 2.004 (`Sans2.004`)
- SC source: `https://raw.githubusercontent.com/notofonts/noto-cjk/Sans2.004/Sans/Variable/TTF/Subset/NotoSansSC-VF.ttf`
- SC source SHA-256: `d68bafcb48a2707749396aa12bbbd833cb70401f3a9a689fd2902c7e0d295964`
- JP source: `https://raw.githubusercontent.com/notofonts/noto-cjk/Sans2.004/Sans/Variable/TTF/Subset/NotoSansJP-VF.ttf`
- JP source SHA-256: `f4b373b226668ee33a6e54b02823dcd2d1209f17159f777421ae8c2275160369`

The 400 and 600 files are static instances made from those pinned variable
sources, then subset with FontTools/Brotli against the complete product-copy
corpus, all 179 airline-registry region labels generated with explicit
`{ type: "region", style: "short", fallback: "code" }`, the same public
Production facility/live-summary snapshot, and shared punctuation ranges.
Both weights use the same locale corpus because Airport airline metadata uses
weight 400 while registered-country rows use weight 600. The exact 2.004
license is retained as `NOTO-CJK-OFL-1.1.txt`.

The browser regression in `e2e/typography.spec.ts` compares actual glyph
rasters with the font's missing-glyph raster. It covers all reachable registry
countries at both rendered weights and structured official facility fallbacks,
so a loaded font file with incomplete coverage fails before a release even
when `document.fonts.check()` would incorrectly report success. Production
visual validation repeats the check against the then-current public provider
rows; provider-corpus coverage must be refreshed when those rows add glyphs.

## 2026-09-12 UI copy refresh

The SC/JP 400 and 600 subsets were regenerated from the same SHA-256-verified
2.004 sources. Their corpus is the union of every previously bundled glyph
(including the provider snapshot) and all current app/lib product copy.
The KORETAIL Sans subset was refreshed from the SHA-256-verified full Pretendard
WOFF2 with the same union policy and its existing renamed name table.
Existing family names, weights and OFL licenses are retained. This adds missing
new copy/holiday characters without introducing external font requests.

## 2026-09-22 airport date copy refresh (review branch)

Only the SC 400/600 subsets needed new characters for the stored-date controls.
They were regenerated from the same SHA-256-verified 2.004 source using
FontTools 4.65.0 and Brotli 1.2.0. The corpus preserves all 2,159 existing
codepoints and adds two from current app/lib copy (2,161 total). Resulting
WOFF2 sizes are 269,028 and 272,812 bytes. Existing layout features, names,
weights and licenses are preserved; KO/JP assets and typography are unchanged.
This branch remains unmerged and does not change the running UI trial.
## 2026-09-21 industry guide copy refresh

The same checksum-verified upstream sources were used with FontTools 4.65.0
and Brotli 1.2.0. Each subset retains the union of its existing cmap and all
current app/lib `.ts`, `.tsx`, `.css`, `.mjs` and `.json` copy supported by the
source font. The KORETAIL Sans renamed name table is preserved; Noto instances
remain at weights 400 and 600. No family, CSS weight or font source changed.
Layout features are limited to the feature tags already present in each
original subset, avoiding unrelated alternate glyph expansion. Final sizes
remain within the existing 300 KB Korean / 320 KB CJK per-face budgets:
226,772 bytes (Korean), 277,860 / 281,668 (SC), 215,432 / 217,728 (JP).

Verified cmap growth: KORETAIL Sans 1,502 → 1,508; SC at each weight
2,159 → 2,223; JP at each weight 1,783 → 1,833. Every previously bundled
code point remains. The new playbook corpus initially lacked 6 Korean,
34 Chinese and 33 Japanese characters in its primary subset; after refresh
it lacks none. Browser coverage includes every sector in four languages.

## 2026-09-23 latest-main reconciliation

Merged main 43ce9f61af0fdde126ff7369992755098e4f6b8a, retaining #207's Korean-page font loading restrictions and #208's GitHub-record policy. The previously prepared Korean subset already contains all 1,502 main code points plus the six new playbook syllables; no font regeneration or full-font loading was needed. Generated the new main coverage fixture directly from that 226,772-byte font (1,508 code points, zero removed). Existing four CJK subset files retain the guide's required characters and unchanged budgets. Browser checks still verify that Korean shell text does not fetch the 2 MB full font. No collector, schedule, dependency or runtime API change.

## 2026-09-23 ordered review integration

PR #205 follows #206. FontTools cmap comparison confirmed that both guide SC faces already contain all 2,161 airport-date code points (2,223 total), so the guide faces are retained without regeneration. No airport glyph is removed. The Korean font loading restriction from latest main remains intact.

## 2026-09-28 business prep copy refresh (PR #223, review branch)

The business prep, usual comparison and staff share copy added Chinese and
Japanese characters the SC/JP subsets did not carry, so those characters would
have been drawn from a system fallback face in the middle of a line. The SC/JP
400 and 600 subsets were regenerated from the same pinned 2.004 sources, whose
SHA-256 was checked again before use (SC `d68bafcb…5964`, JP `f4b373b2…0369`),
with FontTools 4.66.0 and Brotli 1.2.0 and the union policy above: static
`wght` 400/600 instance → subset to the existing cmap plus every current app/lib
`.ts`, `.tsx`, `.css`, `.mjs` and `.json` code point the source supports →
WOFF2. Options: layout features limited to the tags already present (GSUB
`ccmp liga locl vert vrt2`, GPOS `halt kern vert vhal vkrn vpal`), all name IDs
and languages kept, no glyph names, no hinting, empty `.notdef`.

The pipeline was first run with the existing cmaps only: every decoded table
(`glyf`, `cmap`, `name`, `OS/2`, `GSUB`, `GPOS`, `hmtx`, `vmtx`, `BASE`, `STAT`
and the rest) matched the shipped files exactly; only `head.modified` and
`checkSumAdjustment` (the save timestamp) differed.

- SC at each weight: 2,223 → 2,235 code points, adding ■做六剔床暖梨燥片禁章響.
- JP at each weight: 1,833 → 1,847 code points, adding ■做六剔土干床暖梨燥片禁章響.
- 梨 (梨泰院, Itaewon) was already in main's copy and missing from both subsets;
  the others come from this branch's copy. No bundled code point was removed.
- Sizes: SC 279,408 / 283,396 bytes; JP 217,164 / 219,460 bytes, inside the
  320 KB per-face budget. KORETAIL Sans is unchanged: its Hangul coverage test
  passes without regeneration.
- `lib/share-wrap.ts` writes its CJK range with `\u` escapes, so range ends such
  as U+9FFF are not mistaken for printed copy.

Owner UI Lock: only these four font hashes are re-approved.

## 2026-09-28 holiday and weekly check copy refresh (PR #224, review branch)

Same sources, checksums, tools, options and union policy as the PR #223 entry
above, applied on top of its subsets for the official China/Japan holiday
names and the week-ahead, weekly check and feeling-log copy.

- SC at each weight: 2,235 → 2,255 code points, adding
  七八农劳労憲敬春昭烘焙皇菓華製誕謝趣閑閣.
- JP at each weight: 1,847 → 1,868 code points, adding
  七八労憲敬旦春昭烘焙皇老腊菓華製誕謝趣閑閣. Simplified forms the JP source
  does not carry (农, 劳, 庆 and others) stay with the SC face.
- No bundled code point was removed. Sizes: SC 282,024 / 286,120 bytes;
  JP 219,848 / 222,052 bytes, inside the 320 KB per-face budget.

Owner UI Lock: only these four font hashes are re-approved.

## 2026-10-20 airport-focus preview copy

The isolated airport-focus preview and its checked-in holiday snapshot introduce
nine Hangul syllables: `괌둠딘웅윤쥣칭킵힌` (U+AD0C, U+B460, U+B518,
U+C6C5, U+C724, U+C963, U+CE6D, U+D0B5, U+D78C). Regenerated KORETAIL Sans
from the same Pretendard 1.3.9 TTF, after re-verifying SHA-256
`3090ccde0442bb347aa7685d9ba8b17436a60682df6e8f92a9a670de14056e22`, using
FontTools 4.66.0 and Brotli 1.2.0.

The corpus is the union of all 1,509 previously shipped codepoints and the
Hangul printed by current app/lib copy and the airport-focus preview JSON,
including the reviewed holiday descriptions. No previous codepoint is removed.
The same pipeline with the old cmap first reproduced the existing WOFF2
byte-for-byte. Existing name, fvar and STAT tables, KORETAIL family/instance
names, weight range, layout feature set, copyright, attribution and OFL records
are preserved. Every previous encoded glyph retains identical outlines and
advance widths at weights 100, 400, 500, 700 and 900.

The asset grows from 227,508 to 229,012 bytes (+1,504 bytes), with 1,518
codepoints and 852 Hangul syllables, within the existing 300,000-byte budget.
Its SHA-256 is
`0b27b815fb7a1a2aea744595b2fb20555137a368b22b6929814634de6a29c866`.
The coverage fixture was regenerated from this actual cmap and file hash.
No full-font replacement, CSS family/weight/loading change or external font
request is introduced. The existing license files remain unchanged.


## 2026-10-20 airport-focus arrival allowance coverage

The 12-country arrival-allowance preview introduces eleven Hangul syllables:
`괄낭낱닌뗀뤼벡빼잎켤횟` (U+AD04, U+B0AD, U+B0B1, U+B2CC, U+B5C0,
U+B93C, U+BCA1, U+BE7C, U+C78E, U+CF24, U+D69F). The corpus covers current
app/lib product copy and the normalized airport-focus preview JSON. Research
notes that are not rendered by the UI are not included.

KORETAIL Sans was regenerated from the same Pretendard 1.3.9 TTF, with its
pinned SHA-256 `3090ccde0442bb347aa7685d9ba8b17436a60682df6e8f92a9a670de14056e22`
verified, using FontTools 4.66.0 and Brotli 1.2.0. Regenerating with the previous
1,518 codepoints first reproduced the shipped font byte-for-byte. The extension
retains every previous codepoint, exactly preserves name/fvar/STAT tables and
layout feature tags, and preserves outlines and advance widths for all previous
encoded characters at weights 100, 400, 500, 700 and 900. The existing renamed
KORETAIL family/instances, attribution and OFL records remain unchanged.

The asset grows from 229,012 to 230,536 bytes (+1,524 bytes), with 1,529 total
codepoints and 863 Hangul syllables, within the existing 300,000-byte limit.
New SHA-256: `c664500f0bcb70795a85c08b07fbdc99ffd2e138ae6475dad97b4273d3e0a479`.
The coverage fixture is regenerated from this exact font, and both existing
font-coverage tests pass against the current app/lib and preview data corpus.
No font family, CSS size/weight/loading policy, full-font asset or external font
request changes. Synchronize only the existing font lock hash and scoped record;
preserve all protected paths, earlier approval records and enforcement tests.

### Final reviewed copy, 2026-10-20

The same verified build adds only 썬 and 튜 (1,529 to 1,531 codepoints).
The previous 1,681 glyphs retain identical outlines, widths and static left-side
bearings at all nine named weights; name/fvar/STAT remain identical.
Asset: 230,672 bytes (+136 bytes); SHA-256
`cc9ef25f82a074a62dbeff9313f1479c58e14bcf17b30a813504f2cd4dc9e55f`.
The previous font was reproduced byte-for-byte and both coverage tests pass.

## 2026-10-20 official calendar copy coverage

The final official-calendar and holiday-period comparison copy introduces only
Hangul `봄` (U+BD04, spring-break wording) and `욕` (U+C695, New York wording).
The preservation baseline is the existing 1,531-codepoint KORETAIL Sans font
(SHA-256 `cc9ef25f82a074a62dbeff9313f1479c58e14bcf17b30a813504f2cd4dc9e55f`).
The same pinned Pretendard 1.3.9 TTF SHA-256 and FontTools 4.66.0/Brotli 1.2.0
pipeline are reused. Baseline regeneration reproduces the old font byte-for-byte.

All previous codepoints and the exact name/fvar/STAT tables remain intact.
The same layout features, renamed KORETAIL families/instances, attribution and
OFL records are retained. All 1,683 previous glyphs, encoded and unencoded,
retain identical outlines and advance widths at every named weight (100–900),
with unchanged static advance/left-sidebearing metrics. No glyph is removed.

The font grows from 230,672 to 231,228 bytes (+556 bytes), with 1,533 total
codepoints, 867 Hangul syllables and 1,685 glyphs, within the existing
300,000-byte budget. New SHA-256:
`17a22146a9f23cc2a6d8252db3204a021346b5947e7c57cd5b8be5fb6e2e39f8`.
The coverage fixture is regenerated from this exact cmap/hash, and both
existing font-coverage tests pass on the frozen app/lib and normalized preview
JSON corpus. No family, CSS size/weight/loading policy, full-font replacement
or external font request changes. Preserve all protected paths and enforcement
when synchronizing the existing font hash and scoped approval record.

## 2026-10-20 approved change-rate symbol coverage

The explicitly requested increase/decrease convention requires ▲ U+25B2 and
▽ U+25BD. Both glyphs are present in the same pinned Pretendard 1.3.9 source,
but were absent from the prior 1,533-codepoint subset (SHA-256
`17a22146a9f23cc2a6d8252db3204a021346b5947e7c57cd5b8be5fb6e2e39f8`).
This extension adds only those two codepoints. The existing + U+002B and
− U+2212 glyphs, as well as all 867 Hangul syllables including 봄/욕, remain.

The same verified source TTF, FontTools 4.66.0 and Brotli 1.2.0 pipeline are
reused. Regeneration with the previous cmap reproduces the old WOFF2
byte-for-byte. Exact name/fvar/STAT tables, KORETAIL names, layout features,
attribution and OFL records are preserved. Every one of the previous 1,685
glyphs, encoded and unencoded, retains identical outlines and advance widths
at all nine named weights (100–900), with unchanged static left-sidebearings.
The two added glyphs also match the pinned source at every named weight.

The new font has 1,535 codepoints and 1,687 glyphs. WOFF2 recompression yields
231,104 bytes, 124 bytes smaller than the 231,228-byte preservation baseline;
no codepoint or glyph was removed. It remains within the 300,000-byte budget.
New SHA-256:
`f5d6b4d1fc0c946e4c531de335749e681d75cc3399f40c89313bd8588d544a83`.
The actual font cmap contains all four ▲/▽/−/+ symbols. The regenerated
Hangul fixture carries the updated file hash, and both existing coverage
tests pass. No font family, size, weight or loading-policy change is made.
Preserve all earlier approval records and protected paths when synchronizing
the existing font lock hash and scoped approval record.

## 2026-12-20 airport closing report

The Korean report text alone uses KORETAIL Report v1, a renamed variable
subset of SUIT from @sun-typeface/suit 2.0.5 under SIL OFL 1.1. The original
copyright, upstream WOFF2 path, digest and license accompany the font in
`public/licenses/koretail-report-LICENSE.txt`. The app serves the file locally
when the report is opened. There is no preload or change to the shell font.

Use FontTools 4.61.1 and Brotli 1.2.1 with timestamp recalculation disabled.
In name records 1, 3, 4, 6, 16, 21, 25 and 256+, replace the family and
PostScript prefix with KORETAIL Report and KORETAILReport respectively.
Preserve all name IDs, languages and layout features. Subset to printable
ASCII, the Hangul syllables in `lib/airport-close.ts`, the seven Korean
weekday initials, U+25B3 and U+00B7. New glyphs fall back to the UI font.
The result has 206 codepoints and weighs 45,948 bytes.
SHA-256 `61ee143eafc9a6618e7121d419a514ffbd4bb603fb1d0279b035766b5d0d09a4`.

### Text-only airport report

Reproduced the previous report font exactly before appending the 14
syllables in the revised Korean closing report. The same OFL source,
renaming, layout features and weights remain in use. The union contains
220 codepoints in 48,832 bytes. A content version in the stylesheet
refreshes cached copies. SHA-256 `715ab2b1d2a74ba694ecae08c665b76de789e23e2d0f53d65084b8875b8c360d`.
