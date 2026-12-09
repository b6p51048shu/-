// E-E-A-T表示用の共通コンポーネント（出典＋データ確認時期）。
// SEO_SPRINT.md 施策2: areaPage / wardPage / sodaigomiPage（日本語）のコンテンツ末尾に表示する。
// info_url が無ければ oversized_url で代替し、どちらも無ければリンク無しの文言のみ表示する。
// sourceCredit（区市データの source_credit。出典と加工したことの1文）があれば、いつもの1行の下に別の行で出す
// （2026-12-09。行頭の「出典：」は「データの出典：」と表示し、文の中の URL はリンクにする。データの文字列は変えない。
// sourceCredit の無い区市の HTML は変わらない）。

const DEFAULT_DATA_CHECKED = "2026年7月";

type Props = {
  /** リンクラベルに使う自治体名（例: "世田谷区"） */
  entityName: string;
  infoUrl?: string;
  oversizedUrl?: string;
  dataChecked?: string;
  /** 出典と加工したことの表示（1文。区市データの source_credit） */
  sourceCredit?: string;
};

// 文の中の URL（半角の文字だけ。直後の「）」「、」などの全角文字は含めない）
const URL_RE = /(https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'*+;=%]+)/;

function SourceCredit({ text }: { text: string }) {
  const shown = text.replace(/^出典：/, "データの出典：");
  // split に括弧つきの正規表現を渡すと、奇数番目が URL になる
  const parts = shown.split(URL_RE);
  return (
    // 文字・リンクの見た目は .source-note と同じにし、上の行とのあいだの区切り線と余白だけ消す。
    // 長い URL があるので、狭い画面ではみ出さないよう途中で折り返す（globals.css は変えない＝ほかのページの HTML を変えない）
    <p
      className="source-note source-credit"
      style={{ marginTop: ".25rem", paddingTop: 0, borderTop: "none", overflowWrap: "anywhere" }}
    >
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <a key={i} href={p} target="_blank" rel="noopener noreferrer">
            {p}
          </a>
        ) : (
          p
        ),
      )}
    </p>
  );
}

export default function SourceNote({ entityName, infoUrl, oversizedUrl, dataChecked, sourceCredit }: Props) {
  const url = infoUrl ?? oversizedUrl;
  const checked = dataChecked ?? DEFAULT_DATA_CHECKED;

  return (
    <>
      <p className="source-note">
        {url && (
          <>
            出典:{" "}
            <a href={url} target="_blank" rel="noopener noreferrer">
              {entityName}公式サイト
            </a>
            ／
          </>
        )}
        掲載情報は{checked}時点の公式情報に基づきます。最新の情報は必ず公式サイトをご確認ください。
      </p>
      {sourceCredit && <SourceCredit text={sourceCredit} />}
    </>
  );
}
