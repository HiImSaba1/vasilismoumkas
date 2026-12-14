"use server";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {requireAdmin} from "@/lib/admin-auth";
import {getHomepageSettings,homepageSettingsSchema,saveHomepageSettings} from "@/lib/homepage-settings";
import {uploadWebsiteMedia} from "@/lib/website-media";

const value=(data:FormData,key:string)=>String(data.get(key)??"").trim();
export async function saveHomepageSettingsAction(formData:FormData){
  await requireAdmin();
  const testimonialCount=Math.min(Math.max(Number(formData.get("testimonialCount"))||1,1),12);
  const currentHomepage=await getHomepageSettings();
  const parsed=homepageSettingsSchema.safeParse({
    seoH1:currentHomepage.seoH1,faqHeading:currentHomepage.faqHeading,faq:currentHomepage.faq,
    seo:{title:value(formData,"seo.title"),description:value(formData,"seo.description"),image:value(formData,"seo.image"),imageAlt:value(formData,"seo.imageAlt")},
    marqueeCopy:{lines:[value(formData,"marqueeCopy.line.0"),value(formData,"marqueeCopy.line.1")],destinations:value(formData,"marqueeCopy.destinations"),keywords:Array.from({length:6},(_,index)=>value(formData,`marqueeCopy.keyword.${index}`))},
    footerCtaLines:[value(formData,"footerCta.0"),value(formData,"footerCta.1")],
    hero:{imageCaption:value(formData,"hero.imageCaption"),headlineEditorial:value(formData,"hero.headlineEditorial")||"EDITORIAL",headlineWedding:value(formData,"hero.headlineWedding")||"WEDDING",headlinePhotography:value(formData,"hero.headlinePhotography")||"PHOTOGRAPHY",headlineAcross:value(formData,"hero.headlineAcross")||"ACROSS",headlineDestinations:value(formData,"hero.headlineDestinations")||"GREECE & ITALY",accessibleTitle:value(formData,"hero.accessibleTitle")||"Wedding Photographer in Greece & Italy",desktopImage:value(formData,"hero.desktopImage"),mobileImage:value(formData,"hero.mobileImage"),projectHref:value(formData,"hero.projectHref"),imageAlt:value(formData,"hero.imageAlt"),topLeft:value(formData,"hero.topLeft"),topCenter:value(formData,"hero.topCenter"),topRight:value(formData,"hero.topRight"),bottomLeft:value(formData,"hero.bottomLeft"),bottomRight:value(formData,"hero.bottomRight")},
    featuredCards:Array.from({length:3},(_,index)=>({title:value(formData,`card.${index}.title`),subtitle:value(formData,`card.${index}.subtitle`),ctaLabel:value(formData,`card.${index}.ctaLabel`),href:value(formData,`card.${index}.href`),image:value(formData,`card.${index}.image`),alt:value(formData,`card.${index}.alt`),caption:value(formData,`card.${index}.caption`)})),
    featuredEditorial:{eyebrow:value(formData,"featured.eyebrow"),title:value(formData,"featured.title"),subtitle:value(formData,"featured.subtitle"),items:Array.from({length:3},(_,index)=>({title:value(formData,`featured.${index}.title`),subtitle:value(formData,`featured.${index}.subtitle`)}))},
    services:{eyebrow:value(formData,"services.eyebrow"),intro:value(formData,"services.intro"),items:Array.from({length:3},(_,index)=>({title:value(formData,`service.${index}.title`),projectSlug:value(formData,`service.${index}.projectSlug`),description:value(formData,`service.${index}.description`),keywords:value(formData,`service.${index}.keywords`).split(/\r?\n|,/).map(item=>item.trim()).filter(Boolean),image:value(formData,`service.${index}.image`)}))},
    portfolio:{title:value(formData,"portfolio.title"),subtitle:value(formData,"portfolio.subtitle"),buttonLabel:value(formData,"portfolio.buttonLabel"),buttonHref:value(formData,"portfolio.buttonHref"),items:Array.from({length:2},(_,index)=>({title:value(formData,`portfolio.${index}.title`),location:value(formData,`portfolio.${index}.location`),href:value(formData,`portfolio.${index}.href`),image:value(formData,`portfolio.${index}.image`),alt:value(formData,`portfolio.${index}.alt`),caption:value(formData,`portfolio.${index}.caption`)}))},
    story:{eyebrow:value(formData,"story.eyebrow"),title:value(formData,"story.title"),buttonLabel:value(formData,"story.buttonLabel"),buttonHref:value(formData,"story.buttonHref"),videoUrl:value(formData,"story.videoUrl")},
    marqueeImages:Array.from({length:12},(_,index)=>({src:value(formData,`marquee.${index}.src`),alt:value(formData,`marquee.${index}.alt`),caption:value(formData,`marquee.${index}.caption`)})),
    testimonials:{title:value(formData,"testimonials.title"),items:Array.from({length:testimonialCount},(_,index)=>({couple:value(formData,`testimonial.${index}.couple`),location:value(formData,`testimonial.${index}.location`),quote:value(formData,`testimonial.${index}.quote`),image:value(formData,`testimonial.${index}.image`),alt:value(formData,`testimonial.${index}.alt`),caption:value(formData,`testimonial.${index}.caption`)}))},
  });
  if(!parsed.success)redirect(`/admin/homepage?error=${encodeURIComponent(parsed.error.issues[0]?.message??"Check the homepage fields.")}`);
  try{await saveHomepageSettings(parsed.data,value(formData,"homepageVersion"))}catch(error){redirect(`/admin/homepage?error=${encodeURIComponent(error instanceof Error?error.message:"Unable to save homepage settings.")}`)}
  revalidatePath("/");revalidatePath("/admin/homepage");
  redirect("/admin/homepage?saved=1");
}
export async function uploadHomepageMediaAction(formData:FormData){await requireAdmin();try{const file=formData.get("mediaFile");if(!(file instanceof File))throw new Error("Choose an image to upload.");await uploadWebsiteMedia(file,value(formData,"mediaAlt"));revalidatePath("/admin/homepage");revalidatePath("/admin/website")}catch(error){redirect(`/admin/homepage?error=${encodeURIComponent(error instanceof Error?error.message:"Unable to upload image.")}`)}redirect("/admin/homepage?uploaded=1")}
