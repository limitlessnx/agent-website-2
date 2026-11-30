import { NextRequest, NextResponse } from "next/server";
import { createPropertyNormalized } from "@/lib/limitless-property-write";
import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { addPropertyImageUrl, uploadPublicMedia } from "@/lib/supabase-media";
import { createAdminClient } from "@/lib/supabase/admin";

function value(formData: FormData, key: string) {
  return String(formData.get(key) || "");
}

export async function POST(request: NextRequest) {
  try {
    const scope = await requireRealEstateAccess("catalog.write", "portal");
    const contentType = request.headers.get("content-type") || "";
    let payload: Record<string, unknown>;
    let imageFiles: File[] = [];
    let videoFiles: File[] = [];

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const nonEmptyFiles = (key: string) => formData.getAll(key).filter((entry): entry is File => entry instanceof File && entry.size > 0);
      imageFiles = nonEmptyFiles("property_images");
      videoFiles = nonEmptyFiles("property_videos");
      // Backwards compatibility with older clients that used one shared field.
      const legacyFiles = nonEmptyFiles("property_media");
      imageFiles.push(...legacyFiles.filter(file => file.type.startsWith("image/")));
      videoFiles.push(...legacyFiles.filter(file => file.type.startsWith("video/")));
      payload = {
        title: value(formData, "title"),
        price: value(formData, "price"),
        location_area: value(formData, "location_area"),
        location_city: value(formData, "location_city"),
        type: value(formData, "type"),
        status: value(formData, "status") || "active",
        estate_id: value(formData, "estate_id"),
        drive_brochure_link: value(formData, "drive_brochure_link"),
        features: value(formData, "features"),
        description: value(formData, "description"),
      };
    } else {
      payload = (await request.json()) as Record<string, unknown>;
    }

    const requiredFields = [
      ["title", "Property title"],
      ["price", "Price"],
      ["location_area", "Area/community"],
      ["location_city", "City/state"],
      ["type", "Type"],
      ["features", "Title/features"],
      ["description", "Brief/description"],
    ] as const;
    const missing = requiredFields.filter(([name]) => !String(payload[name] || "").trim()).map(([, label]) => label);
    if (missing.length) {
      return NextResponse.json(
        { error: `Please complete: ${missing.join(", ")}.`, code: "missing_property_fields", fields: missing },
        { status: 400 },
      );
    }

    const estateId = String(payload.estate_id || "").trim();
    if (estateId) {
      const { data: estate, error: estateError } = await createAdminClient()
        .from("real_estate_estates")
        .select("id")
        .eq("organization_id", scope.organizationId)
        .eq("id", estateId)
        .maybeSingle();
      if (estateError) throw estateError;
      if (!estate) {
        return NextResponse.json(
          { error: "The selected estate is not available in this organization.", code: "invalid_estate_id" },
          { status: 400 },
        );
      }
    }
    payload.estate_id = estateId || null;
    const created = await createPropertyNormalized(payload, scope.organizationId);
    const property = created[0];
    if (!property?.id) return NextResponse.json({ error: "Property record was not created." }, { status: 502 });

    const uploads = [];
    for (const file of [...imageFiles, ...videoFiles]) {
      uploads.push(await uploadPublicMedia(file, {
        organizationKey: scope.slug,
        organizationId: scope.organizationId,
        propertyId: String(property.id),
        channel: "whatsapp",
      }));
    }
    const firstImage = uploads.find(item => item.mediaType === "image");
    if (firstImage) {
      await addPropertyImageUrl(String(property.id), firstImage.url, scope.organizationId);
      property.drive_photos_link = firstImage.url;
    }

    return NextResponse.json({
      property,
      media: uploads.map(({ url, fileName, mimeType, size, mediaType }) => ({ url, fileName, mimeType, size, mediaType })),
      message: uploads.length ? `Property saved with ${uploads.length} media file(s).` : "Property saved without media.",
    }, { status: 201 });
  } catch (error) {

    return NextResponse.json({ error: error instanceof Error ? error.message : "Property could not be saved." }, { status: 500 });
  }
}
