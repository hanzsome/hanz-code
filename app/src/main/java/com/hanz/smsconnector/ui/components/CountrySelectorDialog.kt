package com.hanz.smsconnector.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun CountrySelectorDialog(
    onCountrySelected: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val countries = listOf(
        "Indonesia" to "+62",
        "United States" to "+1",
        "United Kingdom" to "+44",
        "France" to "+33",
        "Germany" to "+49",
        "Japan" to "+81",
        "South Korea" to "+82",
        "Singapore" to "+65"
    )

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Select Country") },
        text = {
            LazyColumn {
                items(countries) { (name, code) ->
                    CountryItem(name, code, onCountrySelected)
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        }
    )
}

@Composable
fun CountryItem(name: String, code: String, onClick: (String) -> Unit) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick(code) },
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surfaceSecondary
        )
    ) {
        Row(
            modifier = Modifier.padding(16.dp),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(name, style = MaterialTheme.typography.bodyLarge)
            Text(code, style = MaterialTheme.typography.bodyMedium)
        }
    }
}
