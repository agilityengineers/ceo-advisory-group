import { findLink, loadQuestions } from "@/features/admin/outreach/store";
import { LinkGone, OutreachPage } from "@/features/admin/outreach/PublicPages";
import { FeedbackForm } from "@/features/admin/outreach/PublicForms";
import { LINK_GONE } from "@/features/admin/outreach/requests";

export const metadata = { title: "Your feedback", referrer: "no-referrer" };

/** The [Feedback form link] in a feedback request: the current questions, one answer each. */
export default async function FeedbackPage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const found = await findLink("feedback", token);
  if (!found) return <LinkGone message={LINK_GONE} />;
  const questions = await loadQuestions();
  // Their earlier answers, where the question still reads the same.
  const earlier = found.chair.feedback ?? [];
  const answers = questions.map((question) => earlier.find((pair) => pair.question === question)?.answer ?? "");
  return (
    <OutreachPage title="How is your site working for you?" lead="It takes about three minutes. Answer as many questions as you like. Your answers shape what gets built next.">
      <FeedbackForm token={token} questions={questions} answers={answers} />
    </OutreachPage>
  );
}
