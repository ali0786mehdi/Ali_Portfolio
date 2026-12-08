// Download once per worker. Only the model and runtime are fetched remotely.
let generator;
self.onmessage = async ({ data: { question, passages } }) => {
  try {
    if (!generator) {
      const { pipeline, env } = await import('https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2/dist/transformers.min.js');
      env.allowLocalModels = false;
      env.backends.onnx.wasm.numThreads = 1;
      generator = await pipeline('text2text-generation', 'Xenova/flan-t5-small', { quantized: true, revision: '311454e83bc784267fd7eef5940ee854144abbec' });
    }
    self.postMessage({status: 'Reading retrieved context and generating an answer…'});
    const prompt = context => context.trim() + '\n\nBased on the passage above, answer this question: ' + question;
    const fits = text => generator.tokenizer(prompt(text)).input_ids.dims[1] <= 512;
    const ids = [];
    let context = '';
    for (const passage of passages) {
      let text = passage.text;
      while (text && !fits(context + '\n' + text)) text = text.slice(0, -32);
      if (!text.trim()) break;
      context += '\n' + text;
      ids.push(passage.id);
    }
    if (!ids.length) throw new Error('Context exceeds model window');
    const result = await generator(prompt(context), { max_new_tokens: 80, do_sample: false });
    const answer = result[0]?.generated_text?.trim();
    if (!answer) throw new Error('Empty model response');
    self.postMessage({answer, ids});
  } catch {
    self.postMessage({error: true});
  }
};
