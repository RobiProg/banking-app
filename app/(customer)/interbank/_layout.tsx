import React from 'react';
import { Stack } from 'expo-router';
import { InterbankDraftProvider } from './_context';

export default function InterbankLayout() {
  return (
    <InterbankDraftProvider>
      <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }} />
    </InterbankDraftProvider>
  );
}
