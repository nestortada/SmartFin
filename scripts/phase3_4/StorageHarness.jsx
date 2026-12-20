// Fase 3, stage 3.4 close, owner request of 2026-12-20: storage checks on a DEBUGGABLE synthetic APK, so the host can use
// run-as on the module's preferences file (smartfin_secrets.xml). The REAL SmartFinSecretsModule and bridge are used.
// Kept apart from KeystoreHarness.jsx, which stays pinned by the release APK already run on API 24.
// - keystore-at-rest (clean package): stores a synthetic key; the runner then reads the file and checks that the key
//   is absent in clear and in Base64.
// - keystore-corrupt (PreserveData): the runner first overwrote the stored value with well-formed garbage
//   ("iv:ciphertext" that fails the GCM tag); a new process must report no key, and the runner checks the entry is gone.
// The report never contains a key.
import React, {useEffect, useState} from 'react';
import {Linking, NativeModules, Text, View} from 'react-native';
import {getGeminiApiKey, hasGeminiApiKey, saveGeminiApiKey} from './src/native/geminiApiKey';

const KEY_AT_REST = 'synthetic34AtRestKey33333';
const native = NativeModules.SmartFinSecrets;
const cases = [];
const describe = value => (typeof value === 'string' ? {type: 'string', length: value.length} : {type: String(value)});
const check = (condition, message) => {if (!condition) throw Error(message);};
async function step(name, body) {
  try {
    cases.push({name, passed: true, detail: await body()});
  } catch (error) {
    cases.push({name, passed: false, failure: error instanceof Error ? error.message : String(error)});
  }
}

async function atRest() {
  await step('store-synthetic-key', async () => {
    check((await hasGeminiApiKey()) === false, 'package should start without a key');
    await saveGeminiApiKey(KEY_AT_REST);
    check((await hasGeminiApiKey()) === true, 'has should be true');
    const value = await getGeminiApiKey();
    check(value === KEY_AT_REST, 'bridge value differs: ' + JSON.stringify(describe(value)));
    return {length: KEY_AT_REST.length};
  });
}

async function corrupt() {
  // has is asked FIRST: it is the call that must turn the corrupt entry into "no key" and remove it.
  await step('corrupt-entry-is-no-key', async () => {
    const has = await hasGeminiApiKey();
    check(has === false, 'has should be false, got ' + JSON.stringify(has));
    const viaBridge = await getGeminiApiKey();
    check(viaBridge === undefined, 'bridge should give undefined: ' + JSON.stringify(describe(viaBridge)));
    const raw = await native.getGeminiApiKey();
    check(raw === null, 'native should give null: ' + JSON.stringify(describe(raw)));
    return {has};
  });
}

const CAMPAIGNS = {'keystore-at-rest': atRest, 'keystore-corrupt': corrupt};

export default function Harness() {
  const [status, setStatus] = useState('Running Keystore storage campaign');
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
      console.log('SMARTFIN34_RESULT ' + JSON.stringify(report));
      setStatus(report.passed ? 'Passed' : 'FAILED');
    })();
  }, []);
  return <View><Text>{status}</Text></View>;
}
