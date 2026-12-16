package com.hanz.smsconnector.ui.dashboard

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DashboardScreen() {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("SMS Connector") },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.surfacePrimary
                )
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Text("Dashboard", style = MaterialTheme.typography.headlineMedium)
            Text("Floating Panel: Visible", style = MaterialTheme.typography.bodyLarge)
            Text("Country: +62", style = MaterialTheme.typography.bodyLarge)
            Text("Status: Ready", style = MaterialTheme.typography.bodyLarge)
            
            Button(onClick = { /* Show country selector */ }) {
                Text("Select Country")
            }
            
            Button(onClick = { /* Start workflow */ }) {
                Text("Start Workflow")
            }
            
            Button(onClick = { /* Show floating panel */ }) {
                Text("Toggle Floating Panel")
            }
        }
    }
}
