// Phase 3, risk 47 of docs/cierre-fase3.md: the bar hides while the keyboard is open. The real layout is only checked on a phone.
import React from 'react';
import { Keyboard } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
import { BottomNavigation } from '../src/shared/components/BottomNavigation';

test('acceptance: the bar hides while the keyboard is open and comes back when it closes', async () => {
  const listeners: Record<string, () => void> = {};
  const remove = jest.fn();
  const spy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, listener: () => void) => {
    listeners[name] = listener;
    return { remove };
  }) as unknown as typeof Keyboard.addListener);
  try {
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(<BottomNavigation activeTab="home" bottomInset={0} colorScheme="dark" moreMenuVisible={false} onAdd={jest.fn()}
        onMoreActionPress={jest.fn()} onMoreMenuVisibleChange={jest.fn()} onTabPress={jest.fn()} />);
    });
    expect(view.toJSON()).not.toBeNull();
    await act(async () => { listeners.keyboardDidShow!(); });
    expect(view.toJSON()).toBeNull();
    await act(async () => { listeners.keyboardDidHide!(); });
    expect(view.toJSON()).not.toBeNull();
    await act(async () => view.unmount());
    expect(remove).toHaveBeenCalledTimes(2);
  } finally { spy.mockRestore(); }
});
