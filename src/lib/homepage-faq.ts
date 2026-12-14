export const homepageFaqHeading = "Planning your wedding in Greece";
export const homepageSeoH1 = "Destination Wedding Photographer in Greece";
export const homepageFaq = [
  {
    question: "Do you photograph weddings on the Greek islands?",
    answer: "Yes. I’m based in Thessaloniki and travel across Greece. For a wedding in the Cyclades, explore [Claire and Thanos’s story on Naxos](/portfolio/project/claire-thanos). For Crete, follow [Angeliki and Victor](/portfolio/project/angeliki-victor-spinalonga-crete-wedding) from their ceremony on Spinalonga to their seaside reception in Elounda.",
  },
  {
    question: "We love your editorial style, but we’re not used to being photographed. Will you guide us?",
    answer: "Of course. During the ceremony and reception, I photograph what unfolds. For portraits, I’ll find the light, suggest where to stand, and give you time to settle in. You don’t need to know how to pose.",
  },
  {
    question: "We’re planning our wedding in Greece from abroad. How do we book you?",
    answer: "Send me your date, your island or venue, and what you have planned so far. We can meet online, and I’ll put together a proposal with the coverage and travel arrangements. Once you’ve chosen your collection, the signed agreement and deposit reserve your date. [Get in touch](/contact)",
  },
  {
    question: "What is your starting price for wedding photography?",
    answer: "Wedding photography collections start at €2,000, excluding applicable VAT.",
  },
  {
    question: "Do you offer a second photographer?",
    answer: "Yes. Selected wedding collections include two photographers. If you’re getting ready in different places, we can photograph both mornings without asking either of you to change your plans.",
  },
  {
    question: "Do you offer wedding videography?",
    answer: "Yes. Wedding videography is available through my trusted creative partners. Let me know if you’d like both photography and film, and I’ll include the options in your proposal.",
  },
  {
    question: "Can you photograph our welcome dinner or a celebration on another day?",
    answer: "Yes. If you’re bringing everyone together for a welcome dinner or planning a celebration on another day, tell me where and when. I’ll include the coverage for that gathering in your proposal.",
  },
  {
    question: "When will we receive our wedding photographs?",
    answer: "You’ll receive your complete wedding gallery within 16 weeks of your wedding date, through a private online gallery.",
  },
].map((item, index) => ({...item, date: String(index + 1).padStart(2, "0"), hidden: false}));
