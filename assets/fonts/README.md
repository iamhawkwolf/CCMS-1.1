# Document fonts

`NotoSans-Regular.ttf` and `NotoSans-Bold.ttf` are Noto Sans (SIL Open Font License 1.1, see `OFL.txt`), trimmed to the
characters letters need: Latin with accents, common punctuation, currency signs (including the rupee sign U+20B9) and a
few symbols. Trimmed with fontTools (`pip install fonttools`) from the full fonts in the `@expo-google-fonts/noto-sans` package:

```
python -m fontTools.subset NotoSans_400Regular.ttf --output-file=NotoSans-Regular.ttf \
  --unicodes="U+0020-007E,U+00A0-00FF,U+0100-017F,U+2010-2027,U+2030-205E,U+20A0-20CF,U+2122,U+2190-2193" \
  --layout-features="kern,locl,mark,mkmk" --no-hinting --desubroutinize --name-IDs='*'
```

Ligatures are left out on purpose: pdf-lib records them wrongly, which breaks copy and search (for example "Offer").

The PDF code embeds each file whole (`subset: false`): pdf-lib's own subsetter drops glyphs from this font family.
Hindi, Kannada and other scripts need a different font and a shaping engine; until then they print as "?" with a warning.
