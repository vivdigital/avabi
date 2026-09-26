import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from "react";
import { ArrowLeftRight, Download, ImagePlus, QrCode } from "lucide-react";
import {
  LOGO_DEFAULT,
  LOGO_MAX,
  LOGO_MIN,
  LOGO_STEP,
  SIZE_DEFAULT,
  SIZE_OPTIONS,
  buildModel,
  contentHint,
  contrastRatio,
  downloadName,
  isCornerStyle,
  isModuleShape,
  normalizeHex,
  renderQrPng,
  snapLogoPercent,
  type CornerStyle,
  type EccLevel,
  type ModuleShape,
  type QrSpec,
} from "@/lib/qr";

const STORAGE_KEY = "avabi-v1";

const PRESETS = [
  { name: "Classic", fg: "#111111", bg: "#ffffff" },
  { name: "Ink", fg: "#1c1915", bg: "#f3eee4" },
  { name: "Night", fg: "#f4efe6", bg: "#1c1915" },
  { name: "Ember", fg: "#9a3412", bg: "#fff6ee" },
] as const;

const LEVELS: { id: EccLevel; label: string; detail: string }[] = [
  { id: "L", label: "Low", detail: "Recovers about 7%. Smallest code, least durable." },
  { id: "M", label: "Medium", detail: "Recovers about 15%. A solid default for most links." },
  { id: "Q", label: "Quartile", detail: "Recovers about 25%. Better when a logo sits in the middle." },
  { id: "H", label: "High", detail: "Recovers about 30%. Best when the code is printed small or worn." },
];

const MODULES: { id: ModuleShape; label: string }[] = [
  { id: "square", label: "Square" },
  { id: "rounded", label: "Rounded" },
  { id: "circle", label: "Circle" },
];

const CORNERS: { id: CornerStyle; label: string }[] = [
  { id: "square", label: "Square" },
  { id: "rounded", label: "Rounded" },
  { id: "circle", label: "Circle" },
];

type Rendered = {
  url: string;
  key: string;
  spec: QrSpec;
};

type SavedFile = {
  url: string;
  name: string;
  width: number;
};

function isEcc(value: unknown): value is EccLevel {
  return value === "L" || value === "M" || value === "Q" || value === "H";
}

function pngBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(",");
  const mime = /data:([^;,]+)/.exec(dataUrl.slice(0, comma))?.[1] ?? "image/png";
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mime });
}

function previewLabel(
  text: string,
  ecc: string,
  fg: string,
  bg: string,
  corners: CornerStyle,
  hasLogo: boolean,
) {
  const sample = text.length > 48 ? `${text.slice(0, 48)}…` : text;
  const logo = hasLogo ? ", with a center logo" : "";
  return `QR code for ${sample}, ${ecc} correction, ${corners} corners, ${fg} on ${bg}${logo}`;
}

async function scaleLogo(file: File): Promise<string> {
  const source = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read that image."));
    };
    image.src = url;
  });
  const max = 192;
  const scale = Math.min(1, max / Math.max(source.naturalWidth, source.naturalHeight));
  const width = Math.max(1, Math.round(source.naturalWidth * scale));
  const height = Math.max(1, Math.round(source.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not read that image.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);
  return canvas.toDataURL("image/png");
}

function ColorField({
  id,
  label,
  value,
  draft,
  invalid,
  onPick,
  onDraft,
  onCommit,
}: {
  id: string;
  label: string;
  value: string;
  draft: string;
  invalid: boolean;
  onPick: (value: string) => void;
  onDraft: (value: string) => void;
  onCommit: (value: string) => void;
}) {
  return (
    <div className="color-field">
      <label htmlFor={id}>{label}</label>
      <div className="color-row">
        <input
          id={id}
          type="color"
          value={value}
          aria-label={`${label} color`}
          onChange={(event) => onPick(event.target.value)}
        />
        <input
          id={`${id}-hex`}
          className={invalid ? "hex invalid" : "hex"}
          value={draft}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label={`${label} as hex`}
          aria-invalid={invalid}
          onChange={(event) => {
            const next = event.target.value;
            onDraft(next);
            const hex = normalizeHex(next);
            if (hex) onCommit(hex);
          }}
          onBlur={() => {
            const hex = normalizeHex(draft);
            if (hex) onCommit(hex);
            else onDraft(value);
          }}
        />
      </div>
    </div>
  );
}

export function QrStudio() {
  const baseId = useId();
  const contentId = `${baseId}-content`;
  const hintId = `${baseId}-hint`;
  const countId = `${baseId}-count`;
  const fgId = `${baseId}-fg`;
  const bgId = `${baseId}-bg`;
  const sizeId = `${baseId}-size`;
  const sizeHintId = `${baseId}-size-hint`;
  const eccHintId = `${baseId}-ecc`;
  const logoId = `${baseId}-logo`;
  const logoHintId = `${baseId}-logo-hint`;
  const logoSizeId = `${baseId}-logo-size`;

  const [text, setText] = useState("");
  const [fg, setFg] = useState<string>(PRESETS[0].fg);
  const [bg, setBg] = useState<string>(PRESETS[0].bg);
  const [fgDraft, setFgDraft] = useState<string>(PRESETS[0].fg);
  const [bgDraft, setBgDraft] = useState<string>(PRESETS[0].bg);
  const [target, setTarget] = useState(SIZE_DEFAULT);
  const [ecc, setEcc] = useState<EccLevel>("M");
  const [moduleShape, setModuleShape] = useState<ModuleShape>("square");
  const [cornerStyle, setCornerStyle] = useState<CornerStyle>("square");
  const [logo, setLogo] = useState<string | null>(null);
  const [logoPercent, setLogoPercent] = useState(LOGO_DEFAULT);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [image, setImage] = useState<Rendered | null>(null);
  const [savedFile, setSavedFile] = useState<SavedFile | null>(null);
  const [embedded, setEmbedded] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<{
          text: string;
          fg: string;
          bg: string;
          target: number;
          ecc: EccLevel;
          moduleShape: ModuleShape;
          cornerStyle: CornerStyle;
          logo: string;
          logoPercent: number;
        }>;
        if (typeof saved.text === "string") setText(saved.text);
        const nextFg = typeof saved.fg === "string" ? normalizeHex(saved.fg) : null;
        const nextBg = typeof saved.bg === "string" ? normalizeHex(saved.bg) : null;
        if (nextFg) {
          setFg(nextFg);
          setFgDraft(nextFg);
        }
        if (nextBg) {
          setBg(nextBg);
          setBgDraft(nextBg);
        }
        if (
          typeof saved.target === "number" &&
          (SIZE_OPTIONS as readonly number[]).includes(saved.target)
        ) {
          setTarget(saved.target);
        }
        if (isEcc(saved.ecc)) setEcc(saved.ecc);
        if (isModuleShape(saved.moduleShape)) setModuleShape(saved.moduleShape);
        if (isCornerStyle(saved.cornerStyle)) setCornerStyle(saved.cornerStyle);
        if (typeof saved.logo === "string" && saved.logo.startsWith("data:image/")) {
          setLogo(saved.logo);
        }
        if (typeof saved.logoPercent === "number" && Number.isFinite(saved.logoPercent)) {
          setLogoPercent(snapLogoPercent(saved.logoPercent));
        }
      }
    } catch {
      /* Ignore unreadable saved settings. */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          text,
          fg,
          bg,
          target,
          ecc,
          moduleShape,
          cornerStyle,
          logo,
          logoPercent,
        }),
      );
    } catch {
      /* A large logo can exceed storage. The session still has it. */
    }
  }, [hydrated, text, fg, bg, target, ecc, moduleShape, cornerStyle, logo, logoPercent]);

  const model = useMemo(() => buildModel(text, ecc, target), [text, ecc, target]);
  const renderKey = `${text}\u0000${ecc}\u0000${target}\u0000${fg}\u0000${bg}\u0000${moduleShape}\u0000${cornerStyle}\u0000${logoPercent}\u0000${logo ?? ""}`;

  useEffect(() => {
    if (!model.spec) {
      setImage(null);
      return;
    }
    let cancelled = false;
    const key = renderKey;
    void renderQrPng(text, {
      fg,
      bg,
      ecc,
      size: target,
      modules: moduleShape,
      corners: cornerStyle,
      logo,
      logoPercent,
    })
      .then((url) => {
        if (cancelled) return;
        setImage({ url, key, spec: model.spec! });
      })
      .catch(() => {
        if (!cancelled) setImage(null);
      });
    return () => {
      cancelled = true;
    };
  }, [model.spec, text, fg, bg, ecc, moduleShape, cornerStyle, logo, logoPercent, renderKey, target]);

  const level = LEVELS.find((item) => item.id === ecc) ?? LEVELS[1];
  const ready = image !== null && image.key === renderKey && model.spec !== null;
  const exportPx = model.spec?.size ?? target;
  const lowContrast = model.spec !== null && contrastRatio(fg, bg) < 3;
  const fgInvalid = normalizeHex(fgDraft) === null;
  const bgInvalid = normalizeHex(bgDraft) === null;
  const snapped = model.spec !== null && model.spec.size !== target;

  const sizeHint = !model.spec
    ? "1024, 768, 512, 384, 256, 192, or 128 pixels."
    : snapped
      ? `Raised to ${model.spec.size}×${model.spec.size} so each module stays at least 2 pixels.`
      : `PNG is ${model.spec.size}×${model.spec.size}. Modules stay sharp, quiet zone included.`;

  useEffect(() => {
    setEmbedded(window.parent !== window);
  }, []);

  useEffect(() => {
    if (!savedFile) return;
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSavedFile((current) => {
          if (current) URL.revokeObjectURL(current.url);
          return null;
        });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [savedFile]);

  function closeFile() {
    setSavedFile((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
  }

  function commitForeground(value: string) {
    setFg(value);
    setFgDraft(value);
  }

  function commitBackground(value: string) {
    setBg(value);
    setBgDraft(value);
  }

  async function onLogoFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setLogoError("Use an image file, such as a PNG or JPG.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setLogoError("That image is too large. Use one under 8 MB.");
      return;
    }
    try {
      setLogo(await scaleLogo(file));
      setLogoError(null);
    } catch {
      setLogoError("Could not read that image.");
    }
  }

  function onDownload() {
    if (!ready || !image) return;
    const name = downloadName(text);
    const blob = pngBlob(image.url);
    const url = URL.createObjectURL(blob);
    setSavedFile((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return { url, name, width: image.spec.size };
    });
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  return (
    <main>
      <form
        className="studio"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <header className="studio-head">
          <div className="brand">
            <img src="/favicon.svg" width={44} height={44} alt="" />
            <div>
              <h1>Avabi</h1>
              <p>A QR code that updates as you type.</p>
            </div>
          </div>
        </header>

        <section className="studio-content panel">
          <div className="field-head">
            <label htmlFor={contentId}>URL or text</label>
            <div className="field-actions">
              <span id={countId} className="count">
                {text.length.toLocaleString()} characters
              </span>
              <button
                type="button"
                className="text-button"
                onClick={() => setText("")}
                disabled={text.length === 0}
              >
                Clear
              </button>
            </div>
          </div>
          <textarea
            id={contentId}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="https://example.com"
            rows={4}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-describedby={`${hintId} ${countId}`}
          />
          <p id={hintId} className="hint">
            {contentHint(text)}
          </p>
        </section>

        <section className="studio-stage panel" aria-labelledby={`${baseId}-preview`}>
          <div className="stage-head">
            <h2 id={`${baseId}-preview`}>Preview</h2>
            {model.spec ? (
              <p className="stage-meta">
                Version {model.spec.version} · {model.spec.modules}×{model.spec.modules}
              </p>
            ) : null}
          </div>
          <div className="stage-well">
            {model.error ? (
              <p className="stage-error" role="alert">
                {model.error}
              </p>
            ) : ready && image ? (
              <img
                src={image.url}
                width={image.spec.size}
                height={image.spec.size}
                alt={previewLabel(text, level.label, fg, bg, cornerStyle, logo !== null)}
              />
            ) : image && model.spec ? (
              <img
                src={image.url}
                width={image.spec.size}
                height={image.spec.size}
                alt="Updating QR code"
              />
            ) : (
              <div className="stage-empty">
                <QrCode aria-hidden="true" strokeWidth={1.75} />
                <p>
                  {text
                    ? "Drawing the code…"
                    : "Type a URL or any text. The code appears here immediately."}
                </p>
              </div>
            )}
          </div>
          {lowContrast ? (
            <p className="warn" role="status">
              These colors are close. Scanners may miss the code — push them further apart.
            </p>
          ) : (
            <p className="hint">Leave the quiet zone intact when you print or post the image.</p>
          )}
          <button type="button" className="download" onClick={onDownload} disabled={!ready}>
            <Download aria-hidden="true" strokeWidth={2} />
            Download PNG
          </button>
        </section>

        <section className="studio-options panel" aria-labelledby={`${baseId}-settings`}>
          <h2 id={`${baseId}-settings`} className="sr-only">
            Settings
          </h2>
          <div className="stack">
            <div>
              <div className="field-head">
                <span id={`${baseId}-colors`}>Colors</span>
                <button
                  type="button"
                  className="swap"
                  onClick={() => {
                    commitForeground(bg);
                    commitBackground(fg);
                  }}
                >
                  <ArrowLeftRight aria-hidden="true" strokeWidth={2} />
                  Swap
                </button>
              </div>
              <div className="color-grid" role="group" aria-labelledby={`${baseId}-colors`}>
                <ColorField
                  id={fgId}
                  label="Foreground"
                  value={fg}
                  draft={fgDraft}
                  invalid={fgInvalid}
                  onPick={commitForeground}
                  onDraft={setFgDraft}
                  onCommit={commitForeground}
                />
                <ColorField
                  id={bgId}
                  label="Background"
                  value={bg}
                  draft={bgDraft}
                  invalid={bgInvalid}
                  onPick={commitBackground}
                  onDraft={setBgDraft}
                  onCommit={commitBackground}
                />
              </div>
              <div className="preset-row">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    className="preset"
                    onClick={() => {
                      commitForeground(preset.fg);
                      commitBackground(preset.bg);
                    }}
                  >
                    <span
                      className="preset-swatch"
                      style={{ background: `linear-gradient(135deg, ${preset.fg} 50%, ${preset.bg} 50%)` }}
                    />
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>

            <fieldset>
              <legend>Modules</legend>
              <div className="segment segment-3">
                {MODULES.map((item) => (
                  <label key={item.id}>
                    <input
                      type="radio"
                      name={`${baseId}-modules`}
                      value={item.id}
                      checked={moduleShape === item.id}
                      onChange={() => setModuleShape(item.id)}
                    />
                    {item.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend>Corners</legend>
              <div className="segment segment-3">
                {CORNERS.map((item) => (
                  <label key={item.id}>
                    <input
                      type="radio"
                      name={`${baseId}-corners`}
                      value={item.id}
                      checked={cornerStyle === item.id}
                      onChange={() => setCornerStyle(item.id)}
                    />
                    {item.label}
                  </label>
                ))}
              </div>
              <p className="hint">The three finder eyes, independently of the body modules.</p>
            </fieldset>

            <fieldset>
              <legend>Logo</legend>
              <div className="logo-row">
                <div className="logo-thumb" aria-hidden="true">
                  {logo ? <img src={logo} alt="" /> : <ImagePlus strokeWidth={1.75} />}
                </div>
                <div className="logo-actions">
                  <label className="text-button file-label">
                    {logo ? "Replace logo" : "Upload logo"}
                    <input
                      id={logoId}
                      className="sr-only"
                      type="file"
                      accept="image/*"
                      aria-describedby={logoHintId}
                      onChange={(event) => {
                        void onLogoFile(event);
                      }}
                    />
                  </label>
                  {logo ? (
                    <button type="button" className="text-button" onClick={() => setLogo(null)}>
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
              {logo ? (
                <div className="logo-size">
                  <div className="field-head">
                    <label htmlFor={logoSizeId}>Logo size</label>
                    <output className="size-readout" htmlFor={logoSizeId}>
                      {logoPercent}%
                    </output>
                  </div>
                  <input
                    id={logoSizeId}
                    type="range"
                    min={LOGO_MIN}
                    max={LOGO_MAX}
                    step={LOGO_STEP}
                    value={logoPercent}
                    aria-valuetext={`${logoPercent} percent of the code`}
                    onChange={(event) => setLogoPercent(snapLogoPercent(Number(event.target.value)))}
                  />
                </div>
              ) : null}
              {logoError ? (
                <p id={logoHintId} className="warn" role="alert">
                  {logoError}
                </p>
              ) : (
                <p id={logoHintId} className="hint">
                  {logo
                    ? "25% of the code by default, kept clear of the corner eyes. High error correction scans more reliably."
                    : "Optional. It starts at 25% of the code, clear of the corner eyes."}
                </p>
              )}
            </fieldset>

            <div>
              <div className="field-head">
                <label htmlFor={sizeId}>Size</label>
                <output className="size-readout" htmlFor={sizeId}>
                  {exportPx} px
                </output>
              </div>
              <input
                id={sizeId}
                type="range"
                min={0}
                max={SIZE_OPTIONS.length - 1}
                step={1}
                value={Math.max(0, SIZE_OPTIONS.indexOf(target as (typeof SIZE_OPTIONS)[number]))}
                aria-valuetext={`${target} pixel PNG`}
                aria-describedby={sizeHintId}
                onChange={(event) => setTarget(SIZE_OPTIONS[Number(event.target.value)])}
              />
              <p id={sizeHintId} className="hint">
                {sizeHint}
              </p>
            </div>

            <fieldset aria-describedby={eccHintId}>
              <legend>Error correction</legend>
              <div className="segment">
                {LEVELS.map((item) => (
                  <label key={item.id}>
                    <input
                      type="radio"
                      name={`${baseId}-ecc-choice`}
                      value={item.id}
                      checked={ecc === item.id}
                      onChange={() => setEcc(item.id)}
                    />
                    {item.label}
                  </label>
                ))}
              </div>
              <p id={eccHintId} className="hint">
                {level.detail}
              </p>
            </fieldset>
          </div>
        </section>
      </form>
      {savedFile ? (
        <div className="file-overlay" onClick={closeFile}>
          <div
            className="file-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${baseId}-file-title`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="field-head">
              <h2 id={`${baseId}-file-title`}>Finished PNG</h2>
              <button ref={closeRef} type="button" className="text-button" onClick={closeFile}>
                Close
              </button>
            </div>
            <p className="hint">
              {savedFile.name} · {savedFile.width}×{savedFile.width} pixels
            </p>
            <a className="download" href={savedFile.url} download={savedFile.name}>
              <Download aria-hidden="true" strokeWidth={2} />
              Save PNG
            </a>
            <img
              src={savedFile.url}
              width={savedFile.width}
              height={savedFile.width}
              alt={previewLabel(text, level.label, fg, bg, cornerStyle, logo !== null)}
            />
            {embedded ? (
              <p className="hint">
                If a file did not save, use Save PNG or right-click the image. This preview
                sometimes blocks the download; the published page saves it directly.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </main>
  );
}
