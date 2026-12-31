import koffi from 'koffi';

const activeCodePage = koffi
  .load('kernel32.dll')
  .func('uint32_t __stdcall GetACP()') as () => number;

const NAMES: Record<number, string> = {
  874: 'windows-874',
  932: 'shift_jis',
  936: 'gbk',
  949: 'euc-kr',
  950: 'big5',
  65001: 'utf-8',
};

export const systemEncoding = (): string => {
  const page = activeCodePage();
  return NAMES[page] ?? (page >= 1250 && page <= 1258 ? `windows-${page}` : 'windows-1252');
};
