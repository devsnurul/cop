// Only for the web build, which exists for tests and screenshots. A phone uses the Keychain or Keystore.
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 0;
export const getItemAsync = (key: string) => Promise.resolve(localStorage.getItem(key));
export const setItemAsync = (key: string, value: string) => Promise.resolve(localStorage.setItem(key, value));
export const deleteItemAsync = (key: string) => Promise.resolve(localStorage.removeItem(key));
