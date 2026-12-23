import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

// D-G1 (fase 3): text approved by the owner on 2026-12-19; key sections (D-G3 = A) approved on 2026-12-20
// for AI_DISCLOSURE_VERSION '2026-12-20'.
// Single source for the consent modal and for «Qué se envía»; any change must bump AI_DISCLOSURE_VERSION.
export const AI_DISCLOSURE = {
  title: 'Asistente de IA',
  intro: 'El asistente usa Gemini API, de Google, con tu propia clave, para convertir lo que escribes o dictas en un borrador de operaciones. Está desactivado hasta que lo actives aquí. Guardar la clave no lo activa.',
  sections: [
    {
      heading: 'Qué se envía a Google cada vez que pides algo',
      bullets: [
        'Tu solicitud tal como la escribes o la dictas, con cualquier dato que incluya: importes, saldos, nombres, notas o lo que sea.',
        'La fecha y hora actuales y la zona horaria.',
        'Tus cuentas activas (nombre, tipo e institución), tus categorías y subcategorías activas, y sus identificadores internos.',
        'Al corregir un borrador, además: el borrador completo, con todos los valores que tenga, incluidos los que escribiste, y tus respuestas a las preguntas anteriores.',
      ],
    },
    { heading: 'Qué no se envía por sí solo', body: 'Los saldos y la deuda de tus cuentas, tus movimientos, extractos y cuotas, tus notas guardadas, tu PIN ni tus respaldos. Solo salen si tú los escribes o los dictas en una solicitud. Evita escribir o dictar contraseñas, tu PIN, números completos de tarjeta o de cuenta y documentos de identidad.' },
    { heading: 'Cómo viaja', body: 'La conexión usa HTTPS. Google puede procesar los datos en servidores fuera de Colombia.' },
    { heading: 'Tu clave de Gemini y sus condiciones', body: 'Cada solicitud usa la clave de Gemini API que creaste en tu cuenta de Google; SmartFin no tiene clave ni servidor propios. Las condiciones de uso de datos, la cuota y cualquier cobro dependen del proyecto de Google de esa clave. En el plan gratuito, Google puede usar lo que envías para mejorar sus productos, y revisores humanos pueden leerlo. No escribas datos que no quieras compartir con Google.' },
    { heading: 'Dónde se guarda tu clave', body: 'Cifrada solo en este dispositivo (Android Keystore). No entra en tu base de datos, tus borradores, tus respaldos ni tus CSV; solo sale hacia Google con cada solicitud. Puedes quitarla en Ajustes → «Asistente de IA» → «Quitar clave de Gemini»; desinstalar la app también la borra. Para anularla del todo, revócala en tu cuenta de Google.' },
    { heading: 'Dictado por voz', body: 'Usa el reconocedor de voz del sistema; en la mayoría de dispositivos es el de Google, y puede enviar tu audio a sus servidores para transcribirlo. Solo funciona con el asistente activo; sin conexión, escribe tu solicitud.' },
    { heading: 'Tus borradores se quedan en el dispositivo', body: 'La respuesta de Gemini se guarda como borrador local. Nada se registra hasta que revisas y pulsas «Confirmar».' },
    { heading: 'Cómo desactivarlo', body: 'En Ajustes → «Asistente de IA», cuando quieras. Al desactivarlo no se envía nada más, y los borradores que tengas se pueden seguir confirmando o cancelando. Lo que ya se envió no se puede retirar de Google desde la app. Si este texto cambia, te volveremos a pedir que lo aceptes.' },
  ] as { heading: string; body?: string; bullets?: string[] }[],
  accept: 'Activar',
  decline: 'Ahora no',
} as const;

export type AiDisclosureColors = { border: string; card: string; muted: string; onPrimary: string; primary: string; text: string };

/** With `onAccept` it asks for consent ([Activar] [Ahora no]); without it, it only shows «Qué se envía». */
export function AiDisclosureModal({ colors, onAccept, onClose, visible }: {
  colors: AiDisclosureColors;
  onAccept?: () => void;
  onClose: () => void;
  visible: boolean;
}) {
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.backdrop}>
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ScrollView contentContainerStyle={styles.content}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{AI_DISCLOSURE.title}</Text>
            <Text style={[styles.body, { color: colors.text }]}>{AI_DISCLOSURE.intro}</Text>
            {AI_DISCLOSURE.sections.map(section => (
              <View key={section.heading} style={styles.section}>
                <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>{section.heading}</Text>
                {section.body ? <Text style={[styles.body, { color: colors.muted }]}>{section.body}</Text> : null}
                {section.bullets?.map(bullet => <Text key={bullet} style={[styles.body, { color: colors.muted }]}>• {bullet}</Text>)}
              </View>
            ))}
          </ScrollView>
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={onClose} style={[styles.button, { borderColor: colors.border }]}>
              <Text style={[styles.buttonText, { color: colors.text }]}>{onAccept ? AI_DISCLOSURE.decline : 'Cerrar'}</Text>
            </Pressable>
            {onAccept ? (
              <Pressable accessibilityRole="button" onPress={onAccept} style={[styles.button, { backgroundColor: colors.primary, borderColor: colors.primary }]}>
                <Text style={[styles.buttonText, { color: colors.onPrimary }]}>{AI_DISCLOSURE.accept}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 12 },
  backdrop: { alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.58)', flex: 1, justifyContent: 'center', padding: 16 },
  body: { fontSize: 14, lineHeight: 21 },
  button: { alignItems: 'center', borderRadius: 12, borderWidth: 1, flexGrow: 1, justifyContent: 'center', minHeight: 48, minWidth: 120, paddingHorizontal: 16 },
  buttonText: { fontSize: 15, fontWeight: '900' },
  content: { gap: 12, paddingBottom: 4 },
  heading: { fontSize: 15, fontWeight: '900', lineHeight: 21 },
  section: { gap: 4 },
  sheet: { borderRadius: 22, borderWidth: 1, maxHeight: '90%', maxWidth: 560, padding: 18, width: '100%' },
  title: { fontSize: 22, fontWeight: '900', lineHeight: 28 },
});
