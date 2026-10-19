// The consent wordings for recording a supplier conversation (French, English, Chinese). ONE source for the phone (shown to the people recorded) and the server (it accepts only the SHA-256 of
// a wording defined here, and keeps which one was shown). French is the reference text. The English and Chinese versions are working translations to help the people concerned understand:
// they are NOT legally validated (no lawyer has read them) and must be reviewed before any real use.
export const CONSENT_VERSION = 'supplier-informed-v2';
export const CONSENT_PARTICIPANTS = 'all-informed-and-agreed';
export const CONSENT_TRANSMISSION = 'soniox';
export const LANGS = ['fr', 'en', 'zh'];

/** Recording + transmission to the transcription service. Required. */
export const RECORDING_TEXTS = Object.freeze({
  fr: "Information : cette conversation va être enregistrée ; son audio sera envoyé à Soniox, un service tiers de transcription, pour être transcrit en texte. La transcription et les données commerciales qui en sont extraites (prix, quantités, délais, références) seront rangées dans le dossier fournisseur. Je confirme que toutes les personnes qui parlent dans cet enregistrement ont été informées de cet enregistrement et de cet envoi à Soniox, et qu'elles les ont acceptés. L'audio est supprimé du serveur après la transcription ; la transcription complète est gardée au plus 30 jours ; chaque personne peut demander la suppression à tout moment.",
  en: "Information: this conversation will be recorded; its audio will be sent to Soniox, a third-party transcription service, to be turned into text. The transcript and the commercial data extracted from it (prices, quantities, lead times, references) will be filed in the supplier record. I confirm that everyone who speaks in this recording has been told about the recording and about this transfer to Soniox, and has agreed to both. The audio is deleted from the server after transcription; the full transcript is kept for 30 days at most; any person may ask for deletion at any time.",
  zh: "告知：本次对话将被录音；录音将发送给第三方转写服务商 Soniox，转换为文字。转写文本以及从中提取的商业信息（价格、数量、交期、型号）将保存到供应商档案中。本人确认：所有在本录音中说话的人均已被告知本次录音及发送至 Soniox，并且已同意。服务器在转写完成后删除录音；完整的转写文本最多保存 30 天；任何人可随时要求删除。",
});
/** Keeping the audio for listening again. Optional, SEPARATE. */
export const RETAIN_TEXTS = Object.freeze({
  fr: "Facultatif, séparé : je demande aussi que l'audio soit conservé sur le serveur au plus 30 jours pour pouvoir le réécouter, et je confirme que toutes les personnes enregistrées y consentent. Il peut être supprimé à tout moment.",
  en: "Optional, separate: I also ask for the audio to be kept on the server for 30 days at most so it can be played back, and I confirm that everyone recorded agrees to this. It can be deleted at any time.",
  zh: "可选，单独同意：本人还要求将录音在服务器上保存最多 30 天，以便回听，并确认所有被录音的人均同意。录音可随时删除。",
});
export const NOT_LEGAL_NOTE = {
  fr: "Les versions anglaise et chinoise sont des traductions de travail, non validées juridiquement.",
  en: "The English and Chinese versions are working translations and are not legally validated.",
  zh: "英文和中文版本为工作翻译，尚未经过法律审核。",
};
