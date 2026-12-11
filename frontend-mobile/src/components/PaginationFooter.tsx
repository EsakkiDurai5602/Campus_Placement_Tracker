import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

interface PaginationFooterProps {
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
  label?: string;
}

export function PaginationFooter({
  hasMore,
  loading,
  onLoadMore,
  label = 'Load More'
}: PaginationFooterProps) {
  if (!hasMore) return null;

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        disabled={loading}
        onPress={onLoadMore}
        style={[styles.button, loading && styles.disabled]}
      >
        <Text style={styles.text}>{loading ? 'Loading...' : label}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', paddingVertical: 12 },
  button: {
    backgroundColor: '#4f46e5',
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 10
  },
  disabled: { opacity: 0.6 },
  text: { color: '#ffffff', fontSize: 13, fontWeight: '700' }
});
