/** 画面に出る言葉はすべてここに */
export const COPY = {
  opening: { to: (who: string) => [`${who}に、`, '編みたての年賀状が', '届いています。'], plain: ['あなたに、', '編みたての年賀状が', '届いています。'], button: '毛糸を引く', note: '音が出ます　約40秒' },
  name: {
    heading: ['だれに', '編みますか？'], description: '名前を入れると、ひと目ずつ編んでいきます。', label: '贈る相手の名前', placeholder: '例：ゆい、お母さん',
    limit: (n: number) => `${n}文字までです`, preview: (who: string) => `「${who}」と編みます`, hint: '呼びなれた名前でどうぞ', note: '名前はどこにも保存・送信されません',
    button: '編みはじめる', make: '年賀状を編む', preparing: '毛糸を用意しています…',
  },
  end: {
    from: ['次は、あなたから。', '大切な人の名前も、編んで贈りませんか？'], made: (who: string) => [`${who}の年賀状が、`, '編みあがりました。'], madeNote: '開くと、この名前で映像が始まります。',
    line: 'LINEで贈る', copy: 'URLをコピー', share: 'その他の方法で共有', give: '次の人に編む', again: 'もう一度見る', preview: '映像を見てみる', another: '別の人にも編む',
    copied: 'URLをコピーしました', copiedAll: '文章とURLをコピーしました', failed: 'コピーできませんでした。下のURLを長押ししてください',
  },
  sound: { open: '音量', mute: '消音', unmute: '音を出す', volume: '音量' },
  skip: 'とばす', resume: 'タップして続ける',
} as const;

export interface Caption { from: number; to: number; lines: readonly string[]; at: 'top' | 'low' | 'sky' | 'foot'; big?: boolean }
export const CAPTIONS: readonly Caption[] = [
  { from: 0.5, to: 2.5, lines: ['ひと目、', 'ひと目。'], at: 'top' },
  { from: 2.9, to: 4.9, lines: ['気持ちを、', '編みました。'], at: 'top' },
  { from: 6.2, to: 7.35, lines: ['羊が一匹'], at: 'low' },
  { from: 7.45, to: 8.6, lines: ['羊が二匹'], at: 'low' },
  { from: 8.7, to: 9.85, lines: ['羊が三匹'], at: 'low' },
  { from: 9.95, to: 13.5, lines: ['羊が…　羊が…', '眠っている場合ではありません。'], at: 'low' },
  { from: 13.75, to: 15.5, lines: ['年が、明けました。'], at: 'low', big: true },
  { from: 17.3, to: 22.4, lines: ['編みまして、', 'おめでとうございます。'], at: 'sky', big: true },
  { from: 25.4, to: 28.6, lines: ['いま編んでいるのは、', 'あなたの名前です。'], at: 'top' },
  { from: 33.7, to: 37.3, lines: ['あなたの一年が、', 'ぽかぽかでありますように。'], at: 'foot' },
];
