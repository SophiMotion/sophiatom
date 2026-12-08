import assert from 'node:assert/strict';
import test from 'node:test';
import {languageOptions, translate} from '../src/translations.mjs';
import {localizeStockRemote} from '../src/remoteLanguage.mjs';

test('Simplified Chinese uses native labels for the language menu and view controls', () => {
  assert.equal(languageOptions.find(([locale]) => locale === 'zh-CN')[1], '简体中文');
  const views = ['等轴', '顶视', '正视', '右视'];
  const labels = locale => views.map(key => translate(locale, key));
  assert.deepEqual(labels('zh-CN'), views);
  assert.deepEqual(labels('en'), ['Isometric', 'Top', 'Front', 'Right']);
  assert.equal(translate('zh-CN', '动作编排'), '动作编排');
  assert.equal(translate('en', '动作编排'), 'Vibe Coding');
});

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
