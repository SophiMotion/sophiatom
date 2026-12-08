import assert from 'node:assert/strict';
import test from 'node:test';
import {translate} from '../src/translations.mjs';
import {localizeStockRemote} from '../src/remoteLanguage.mjs';

test('Japanese and Korean translate the workbench and preserve interpolation values', () => {
  const source = '第 {0} 步，共 {1} 步';
  for (const [locale, script] of [['ja', /[ぁ-ゖァ-ヺ]/], ['ko', /[가-힣]/]]) {
    assert.match(translate(locale, '安装手机支架'), script);
    const text = translate(locale, source, 3, 11);
    assert.match(text, script);
    assert.match(text, /3/);
    assert.match(text, /11/);
    assert.doesNotMatch(text, /\{\d+\}/);
    assert.equal(translate(locale, '第 3 步，共 11 步'), text);
  }
  assert.equal(translate('en', source, 3, 11), 'Step 3 of 11');
  assert.equal(translate('zh-CN', source, 3, 11), '第 3 步，共 11 步');
});

test('the bundled remote labels and document language follow the selected locale', () => {
  const source = '<html lang="zh-CN"><button>按住前进</button></html>';
  assert.match(localizeStockRemote(source, 'ja'), /lang="ja"><button>[^<]*[ぁ-ゖァ-ヺ]/);
  assert.match(localizeStockRemote(source, 'ko'), /lang="ko"><button>[^<]*[가-힣]/);
  assert.equal(localizeStockRemote(source, 'zh-CN'), source);
  assert.equal(localizeStockRemote(source, 'unsupported'), source);
});
