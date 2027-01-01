// In 2.0.6 a nested question can emit a form without a location. The TUI
// then misses the native prompt. Refresh only the Pass form, never answer it.
export default {
  id: 'fundlix-pass',
  setup({ data }) {
    return data.on('form.created', ({ data: { form } }) => {
      if (form.metadata?.kind !== 'question' || form.fields[0]?.title !== 'Pass · pass_read') return;
      data.session.form.invalidate(form.sessionID);
      void data.session.form.sync(form.sessionID).catch(() => {});
    });
  }
};
