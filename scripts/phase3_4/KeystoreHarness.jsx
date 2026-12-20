// Fase 3, stage 3.4 close (D-G3 = A): synthetic APK only (com.smartfin.snapshot5b2.tests). Exercises the REAL
// SmartFinSecretsModule (Android Keystore AES-GCM) through the REAL bridge src/native/geminiApiKey.ts, plus the raw
// native module for what the bridge hides (native validation, null answers). Keys are synthetic. The report holds
// booleans, error codes and lengths only: it never contains a key, so the logcat check can demand that none appears.
// - keystore-main (clean package): empty state, rejections in JS and natively, save/read, overwrite, 256 chars,
//   clear (twice), save after clear, and a stored key left for the restart campaign.
// - keystore-restart (PreserveData, after a force-stop): the key survives a new process, then is removed.
import React, {useEffect, useState} from 'react';
import {Linking, NativeModules, Text, View} from 'react-native';
import {
  clearGeminiApiKey, GEMINI_API_KEY_INVALID_MESSAGE, getGeminiApiKey, hasGeminiApiKey, saveGeminiApiKey,
} from './src/native/geminiApiKey';

const KEY_A = 'synthetic34KeyA0000000000';
const KEY_B = 'synthetic34KeyB1111111111';
const KEY_MAX = 'S'.repeat(256);
const KEY_RESTART = 'synthetic34RestartKey2222';
const native = NativeModules.SmartFinSecrets;
const cases = [];
const describe = value => (typeof value === 'string' ? {type: 'string', length: value.length} : {type: String(value)});

async function step(name, body) {
  try {
    const detail = await body();
    cases.push({name, passed: true, detail});
  } catch (error) {
    cases.push({name, passed: false, failure: error instanceof Error ? error.message : String(error)});
  }
}
const check = (condition, message) => {if (!condition) throw Error(message);};
async function expectStored(expected) {
  check((await hasGeminiApiKey()) === true, 'has should be true');
  const viaBridge = await getGeminiApiKey();
  check(viaBridge === expected, 'bridge value differs: ' + JSON.stringify(describe(viaBridge)));
  const raw = await native.getGeminiApiKey();
  check(raw === expected, 'native value differs: ' + JSON.stringify(describe(raw)));
  return {length: expected.length};
}
async function expectEmpty() {
  check((await hasGeminiApiKey()) === false, 'has should be false');
  const viaBridge = await getGeminiApiKey();
  check(viaBridge === undefined, 'bridge should give undefined: ' + JSON.stringify(describe(viaBridge)));
  const raw = await native.getGeminiApiKey();
  check(raw === null, 'native should give null: ' + JSON.stringify(describe(raw)));
  return {empty: true};
}
async function rejects(run) {
  try {await run();} catch (error) {return error;}
  throw Error('expected a rejection');
}

async function main() {
  await step('module-present', async () => {
    check(native && typeof native.saveGeminiApiKey === 'function', 'SmartFinSecrets is not registered');
    return {methods: ['saveGeminiApiKey', 'hasGeminiApiKey', 'getGeminiApiKey', 'clearGeminiApiKey'].every(m => typeof native[m] === 'function')};
  });
  await step('initial-empty', expectEmpty);
  await step('bridge-rejects-invalid', async () => {
    const invalid = ['', '   ', 'a b', 'a\nb', 'x'.repeat(257)];
    for (const value of invalid) {
      const error = await rejects(() => saveGeminiApiKey(value));
      check(error.message === GEMINI_API_KEY_INVALID_MESSAGE, 'unexpected bridge message');
    }
    await expectEmpty();
    return {rejected: invalid.length};
  });
  await step('native-rejects-invalid', async () => {
    const invalid = ['', 'a b', 'a\tb', 'a\nb', 'a\u00a0b', 'x'.repeat(257)];
    for (const value of invalid) {
      const error = await rejects(() => native.saveGeminiApiKey(value));
      check(error.code === 'INVALID_KEY', 'unexpected native code: ' + error.code);
      check(!value || !String(error.message).includes(value), 'native message repeats the value');
    }
    await expectEmpty();
    return {rejected: invalid.length};
  });
  await step('save-trimmed-and-read', async () => {
    await saveGeminiApiKey('  ' + KEY_A + '  ');
    return expectStored(KEY_A);
  });
  await step('overwrite', async () => {
    await saveGeminiApiKey(KEY_B);
    return expectStored(KEY_B);
  });
  await step('max-length', async () => {
    await saveGeminiApiKey(KEY_MAX);
    return expectStored(KEY_MAX);
  });
  await step('clear-twice', async () => {
    await clearGeminiApiKey();
    await expectEmpty();
    await clearGeminiApiKey();
    return expectEmpty();
  });
  await step('save-after-clear', async () => {
    await saveGeminiApiKey(KEY_A);
    return expectStored(KEY_A);
  });
  await step('prepare-restart', async () => {
    await saveGeminiApiKey(KEY_RESTART);
    return expectStored(KEY_RESTART);
  });
}

async function restart() {
  await step('restart-read', () => expectStored(KEY_RESTART));
  await step('restart-clear', async () => {
    await clearGeminiApiKey();
    return expectEmpty();
  });
}

const CAMPAIGNS = {'keystore-main': main, 'keystore-restart': restart};

export default function Harness() {
  const [status, setStatus] = useState('Running Keystore campaign');
  useEffect(() => {
    (async () => {
      const url = await Linking.getInitialURL();
      const campaign = url?.split('/').pop() ?? '';
      let failure;
      try {
        if (!CAMPAIGNS[campaign]) throw Error('Unrecognized campaign');
        await CAMPAIGNS[campaign]();
      } catch (error) {
        failure = String(error);
      }
      const report = {campaign, passed: !failure && cases.length > 0 && cases.every(c => c.passed), failure, cases};
      // The runner reads this single line from logcat; it carries no key.
      console.log('SMARTFIN34_RESULT ' + JSON.stringify(report));
      setStatus(report.passed ? 'Passed' : 'FAILED');
    })();
  }, []);
  return <View><Text>{status}</Text></View>;
}
