"use server"

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import { geocodeLocation } from "@/lib/utils/geocoding"
import { createAdminClient } from "@/lib/supabase/admin"
import { ownerWallet, reason } from "@/lib/venues/actor"
import { createBusiness } from "@/lib/venues/service"

export async function submitBusiness(formData: FormData) {
  try {
    // The new entry belongs to the wallet that signed in, never to an address from the form.
    const wallet = await ownerWallet()
    if (!wallet) return { success: false, error: "Deine Anmeldung ist abgelaufen. Bitte lade die Seite neu." }
    const supabase = await createClient()

    // Handle logo upload
    let logoUrl: string | null = null
    const logoFile = formData.get("logo_file") as File

    if (logoFile && logoFile.size > 0) {
      const fileExt = logoFile.name.split(".").pop()
      const fileName = `${Date.now()}-logo-${Math.random().toString(36).substring(2)}.${fileExt}`
      const filePath = `business-images/${fileName}`

      const { error: uploadError } = await supabase.storage
        .from("images")
        .upload(filePath, logoFile, {
          cacheControl: "3600",
          upsert: false,
        })

      if (uploadError) {
        console.error("Logo upload error:", uploadError)
        return { success: false, error: "Fehler beim Hochladen des Logos." }
      }

      const { data: urlData } = supabase.storage
        .from("images")
        .getPublicUrl(filePath)
      logoUrl = urlData.publicUrl
    }

    // Handle cover image upload
    let coverImageUrl: string | null = null
    const coverFile = formData.get("cover_file") as File

    if (coverFile && coverFile.size > 0) {
      const fileExt = coverFile.name.split(".").pop()
      const fileName = `${Date.now()}-cover-${Math.random().toString(36).substring(2)}.${fileExt}`
      const filePath = `business-images/${fileName}`

      const { error: uploadError } = await supabase.storage
        .from("images")
        .upload(filePath, coverFile, {
          cacheControl: "3600",
          upsert: false,
        })

      if (uploadError) {
        console.error("Cover upload error:", uploadError)
        return { success: false, error: "Fehler beim Hochladen des Titelbilds." }
      }

      const { data: urlData } = supabase.storage
        .from("images")
        .getPublicUrl(filePath)
      coverImageUrl = urlData.publicUrl
    }

    // Get address and geocode
    const address = formData.get("address") as string
    let latitude: number | null = null
    let longitude: number | null = null

    if (address) {
      const placeData = await geocodeLocation(address)
      if (placeData) {
        latitude = placeData.latitude
        longitude = placeData.longitude
      }
    }

    // Parse opening hours from form data
    let openingHours = {}
    const openingHoursStr = formData.get("opening_hours") as string
    if (openingHoursStr) {
      try {
        openingHours = JSON.parse(openingHoursStr)
      } catch {
        console.error("Failed to parse opening hours")
      }
    }

    const text = (key: string) => (formData.get(key) as string) || null
    const data = await createBusiness(createAdminClient(), wallet, {
      name: text("name"),
      description: text("description"),
      category: text("category") ?? "sonstiges",
      phone: text("phone"),
      email: text("email"),
      website_url: text("website_url"),
      address: address || null,
      latitude,
      longitude,
      opening_hours: openingHours,
      cover_image_url: coverImageUrl,
      logo_url: logoUrl,
      gallery_images: [],
    })

    revalidatePath("/app/gewerbe")
    revalidatePath("/app/profile")

    return { success: true, data }
  } catch (error) {
    console.error("Server error:", error)
    return { success: false, error: reason(error, "Ein unerwarteter Fehler ist aufgetreten.") }
  }
}
