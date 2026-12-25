import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { initI18n, useLanguage } from './i18n';
import Opening, { GREEN, releaseOpening } from './Opening';

// The app module is required only AFTER the saved language has loaded: option
// lists and labels evaluated at module scope call tr() as they load, so they
// must see the right language the first time. A language change reloads the
// JS bundle (i18n/index.js), which re-runs this; the key below is the fallback
// remount for environments without that native hook (Expo Go).
export default function App() {
  const [DriftApp, setDriftApp] = useState(null);
  const lang = useLanguage();
  useEffect(() => {
    initI18n().finally(() => {
      const { default: Loaded } = require('./Drift');
      setDriftApp(() => Loaded);
      setTimeout(releaseOpening, 60); // from here BootSplash speaks for the app
    });
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: GREEN }}>
      {DriftApp && <DriftApp key={lang} />}
      <Opening />
    </View>
  );
}
