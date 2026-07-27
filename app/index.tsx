import { useCallback, useEffect, useState } from 'react';
import { Button, FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { desc } from 'drizzle-orm';

import { db } from '@/src/db/client';
import { scratchNotes } from '@/src/db/schema';

type ScratchNote = typeof scratchNotes.$inferSelect;

/**
 * TEMPORARY — Phase 0 acceptance screen only.
 * Proves SQLite + Drizzle persistence survives an app reload.
 * Delete this screen (and the scratch_notes table/migration) before Phase 1.
 */
export default function DevPersistenceCheckScreen() {
  const [body, setBody] = useState('');
  const [notes, setNotes] = useState<ScratchNote[]>([]);

  const loadNotes = useCallback(async () => {
    const rows = await db.select().from(scratchNotes).orderBy(desc(scratchNotes.id));
    setNotes(rows);
  }, []);

  useEffect(() => {
    let cancelled = false;
    db.select()
      .from(scratchNotes)
      .orderBy(desc(scratchNotes.id))
      .then((rows) => {
        if (!cancelled) setNotes(rows);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const addNote = async () => {
    const trimmed = body.trim();
    if (!trimmed) return;
    await db.insert(scratchNotes).values({
      body: trimmed,
      createdAt: new Date().toISOString(),
    });
    setBody('');
    await loadNotes();
  };

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>Phase 0 — DB smoke test (temporary)</Text>
      <Text style={styles.subheading}>
        Add a note, then fully reload the app. If it&apos;s still here, SQLite persistence works.
      </Text>
      <View style={styles.row}>
        <TextInput
          style={styles.input}
          value={body}
          onChangeText={setBody}
          placeholder="Type a note…"
        />
        <Button title="Add note" onPress={addNote} />
      </View>
      <FlatList
        data={notes}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => (
          <View style={styles.noteRow}>
            <Text style={styles.noteBody}>{item.body}</Text>
            <Text style={styles.noteMeta}>{item.createdAt}</Text>
          </View>
        )}
        ListEmptyComponent={<Text style={styles.empty}>No notes yet.</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: 60, paddingHorizontal: 16 },
  heading: { fontSize: 18, fontWeight: '600' },
  subheading: { color: '#666', marginTop: 4, marginBottom: 16 },
  row: { flexDirection: 'row', gap: 8, marginBottom: 16, alignItems: 'center' },
  input: { flex: 1, borderWidth: 1, borderColor: '#ccc', borderRadius: 6, padding: 8 },
  noteRow: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#eee' },
  noteBody: { fontSize: 16 },
  noteMeta: { fontSize: 12, color: '#999' },
  empty: { color: '#999', marginTop: 24, textAlign: 'center' },
});
