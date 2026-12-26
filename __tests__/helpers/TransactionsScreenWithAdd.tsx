// The app opens a new movement from the bar, through `initialDraft`. This does the same as AppNavigator with a text to press.
import React, { useState } from 'react';
import { Text } from 'react-native';
import { TransactionsScreen } from '../../src/modules/transactions/ui/TransactionsScreen';

export function TransactionsScreenWithAdd(props: React.ComponentProps<typeof TransactionsScreen>) {
  const [draft, setDraft] = useState(props.initialDraft);
  return (
    <>
      <TransactionsScreen {...props} initialDraft={draft} onInitialDraftConsumed={() => setDraft(undefined)} />
      <Text onPress={() => setDraft({ accountId: '', action: 'create' })}>Agregar</Text>
    </>
  );
}
