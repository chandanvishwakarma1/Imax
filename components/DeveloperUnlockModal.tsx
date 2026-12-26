import { useDeveloperAccess } from '@/hooks/useDeveloperAccess';
import { ShieldCheck, ShieldOff, X } from 'lucide-react-native';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

interface DeveloperUnlockModalProps {
  visible: boolean;
  onClose: () => void;
}

export function DeveloperUnlockModal({ visible, onClose }: DeveloperUnlockModalProps) {
  const { isDeveloper, isVerifying, authConfigured, unlock, lock } = useDeveloperAccess();
  const [passphrase, setPassphrase] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleClose = () => {
    setPassphrase('');
    setErrorMsg(null);
    onClose();
  };

  const handleUnlock = async () => {
    setErrorMsg(null);
    const res = await unlock(passphrase);
    if (res.ok) {
      setPassphrase('');
      onClose();
    } else {
      setErrorMsg(res.error);
    }
  };

  const handleLock = async () => {
    await lock();
    setPassphrase('');
    setErrorMsg(null);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.titleWrap}>
              {isDeveloper ? (
                <ShieldOff size={18} color="#FCA5A5" />
              ) : (
                <ShieldCheck size={18} color="#E50914" />
              )}
              <Text style={styles.title}>
                {isDeveloper ? 'Developer Mode Active' : 'Developer Verification'}
              </Text>
            </View>
            <Pressable onPress={handleClose} hitSlop={8}>
              <X size={20} color="#A3A3A3" />
            </Pressable>
          </View>

          {isDeveloper ? (
            <>
              <Text style={styles.desc}>
                Verified developer session is active in encrypted Keystore. Lock it to restore
                standard filtering immediately and clear cached results.
              </Text>
              <Pressable
                onPress={() => void handleLock()}
                disabled={isVerifying}
                style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }]}
              >
                <Text style={styles.primaryBtnText}>Lock Developer Access</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.desc}>
                Enter your server-verified developer passphrase to unlock developer permissions on
                this device.
              </Text>

              {!authConfigured && (
                <Text style={styles.warnText}>
                  Set EXPO_PUBLIC_DEV_AUTH_URL to your Vercel deployment URL before verifying.
                </Text>
              )}

              <TextInput
                value={passphrase}
                onChangeText={setPassphrase}
                placeholder="Developer passphrase"
                placeholderTextColor="#737373"
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
                onSubmitEditing={() => void handleUnlock()}
              />

              {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}

              <Pressable
                onPress={() => void handleUnlock()}
                disabled={isVerifying || !passphrase.trim()}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  (isVerifying || !passphrase.trim()) && styles.btnDisabled,
                  pressed && { opacity: 0.85 },
                ]}
              >
                {isVerifying ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>Verify & Unlock</Text>
                )}
              </Pressable>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#141414',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2A2A2A',
    padding: 18,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 16.5,
    fontWeight: '700',
  },
  desc: {
    color: '#B3B3B3',
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 14,
  },
  warnText: {
    color: '#FCD34D',
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 10,
  },
  input: {
    height: 44,
    backgroundColor: '#1F1F1F',
    borderWidth: 1,
    borderColor: '#333333',
    borderRadius: 8,
    paddingHorizontal: 12,
    color: '#FFFFFF',
    fontSize: 14.5,
    marginBottom: 10,
  },
  errorText: {
    color: '#F87171',
    fontSize: 12.5,
    marginBottom: 10,
  },
  primaryBtn: {
    height: 44,
    borderRadius: 8,
    backgroundColor: '#E50914',
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnDisabled: {
    opacity: 0.5,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
});
